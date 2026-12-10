import { z } from 'zod';
import { findCycle, type Edge } from './graph';
import { levelSchema } from './profile';

// ---------------------------------------------------------------------------
// Learner request
// ---------------------------------------------------------------------------

export const pathRequestSchema = z
  .object({
    topic: z.string().trim().min(5, 'Describe what you want to learn in at least 5 characters').max(300, 'Keep the topic under 300 characters'),
    goalId: z
      .union([z.literal(''), z.uuid()])
      .optional()
      .transform((v) => (v ? v : null)),
    subjectId: z
      .union([z.literal(''), z.uuid()])
      .optional()
      .transform((v) => (v ? v : null)),
    currentLevel: levelSchema,
    targetLevel: levelSchema,
    notes: z
      .string()
      .trim()
      .max(1000, 'Keep notes under 1000 characters')
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((r) => r.targetLevel > r.currentLevel, {
    path: ['targetLevel'],
    message: 'Choose a target level above your current level',
  });
export type PathRequest = z.output<typeof pathRequestSchema>;

// ---------------------------------------------------------------------------
// Generated curriculum: what the model returns (mirrors packages/ai CurriculumSchema)
// ---------------------------------------------------------------------------

export const LESSON_KINDS = ['lesson', 'exercise', 'review'] as const;
export const BLOOM_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as const;
export type LessonKind = (typeof LESSON_KINDS)[number];
export type BloomLevel = (typeof BLOOM_LEVELS)[number];

export interface CurriculumDraft {
  title: string;
  description: string;
  level_from: number;
  level_to: number;
  concepts: { key: string; name: string; summary: string; difficulty: number }[];
  assumed_prior_knowledge: string[];
  prerequisites: { concept: string; requires: string }[];
  modules: {
    title: string;
    summary: string;
    milestone: boolean;
    lessons: {
      title: string;
      kind: LessonKind;
      est_minutes: number;
      objectives: { statement: string; bloom_level: BloomLevel; concepts: string[] }[];
    }[];
  }[];
}

export interface NormalizedConcept {
  slug: string;
  name: string;
  summary: string | null;
  difficulty: number;
}

export interface NormalizedCurriculum {
  title: string;
  description: string | null;
  levelFrom: number;
  levelTo: number;
  estimatedMinutes: number;
  concepts: NormalizedConcept[];
  /** Concepts the learner should already know (not taught in this path). */
  assumedSlugs: string[];
  /** Prerequisite edges between concepts by slug: `from` before `to`. */
  edges: Edge[];
  modules: {
    title: string;
    summary: string | null;
    milestone: boolean;
    lessons: {
      title: string;
      kind: LessonKind;
      estMinutes: number;
      objectives: { statement: string; bloomLevel: BloomLevel; conceptSlugs: string[] }[];
    }[];
  }[];
}

export const CURRICULUM_LIMITS = {
  maxModules: 12,
  maxLessonsPerModule: 12,
  maxLessons: 80,
  maxObjectivesPerLesson: 5,
  minLessonMinutes: 5,
  maxLessonMinutes: 120,
} as const;

/** Lower-case, hyphenated ASCII slug, at most 80 characters (matches the concepts.slug check). */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\+\+/g, ' plus plus ')
    .replace(/#/g, ' sharp ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));

/**
 * Normalises a model-generated curriculum and checks it is coherent enough to teach from.
 * Returns the cleaned curriculum and a list of problems. Problems are phrased for the model, so
 * they can be sent back in one repair round (docs/AI_SYSTEM.md §7).
 *
 * Checks: size limits; every lesson has an objective; every objective names a declared concept;
 * prerequisites refer to declared concepts and form no cycle; a concept's prerequisite is taught no
 * later than the concept itself (or is assumed prior knowledge).
 */
export function normalizeCurriculum(draft: CurriculumDraft): { curriculum: NormalizedCurriculum; problems: string[] } {
  const problems: string[] = [];

  // Concepts: key → slug. Keys are matched after slugifying, so "For loops" and "for-loops" agree.
  const concepts = new Map<string, NormalizedConcept>();
  for (const c of draft.concepts) {
    const slug = slugify(c.key || c.name);
    const name = clean(c.name, 120);
    if (!slug || !name) {
      problems.push(`A concept has an empty key or name (key "${c.key}").`);
      continue;
    }
    if (concepts.has(slug)) {
      problems.push(`Concept key "${c.key}" is declared more than once. Each concept must appear once in "concepts".`);
      continue;
    }
    concepts.set(slug, { slug, name, summary: clean(c.summary, 500) || null, difficulty: clamp(c.difficulty, 1, 5) });
  }
  const ref = (key: string) => {
    const slug = slugify(key);
    return concepts.has(slug) ? slug : null;
  };

  const assumed = new Set<string>();
  for (const key of draft.assumed_prior_knowledge) {
    const slug = ref(key);
    if (slug) assumed.add(slug);
    else problems.push(`assumed_prior_knowledge refers to "${key}", which is not declared in "concepts".`);
  }

  // Modules and lessons.
  if (draft.modules.length === 0) problems.push('The path has no modules.');
  if (draft.modules.length > CURRICULUM_LIMITS.maxModules) problems.push(`Use at most ${CURRICULUM_LIMITS.maxModules} modules (got ${draft.modules.length}).`);
  const totalLessons = draft.modules.reduce((n, m) => n + m.lessons.length, 0);
  if (totalLessons > CURRICULUM_LIMITS.maxLessons) problems.push(`Use at most ${CURRICULUM_LIMITS.maxLessons} lessons in total (got ${totalLessons}).`);

  const firstTaught = new Map<string, number>(); // slug → global lesson index where first taught
  let lessonIndex = 0;
  let estimatedMinutes = 0;
  const modules: NormalizedCurriculum['modules'] = draft.modules.slice(0, CURRICULUM_LIMITS.maxModules).map((m, mi) => {
    const moduleTitle = clean(m.title, 200);
    if (!moduleTitle) problems.push(`Module ${mi + 1} has no title.`);
    if (m.lessons.length === 0) problems.push(`Module "${moduleTitle || mi + 1}" has no lessons.`);
    if (m.lessons.length > CURRICULUM_LIMITS.maxLessonsPerModule) {
      problems.push(`Module "${moduleTitle}" has ${m.lessons.length} lessons; use at most ${CURRICULUM_LIMITS.maxLessonsPerModule}.`);
    }
    const lessons = m.lessons.slice(0, CURRICULUM_LIMITS.maxLessonsPerModule).map((l) => {
      const title = clean(l.title, 200);
      if (!title) problems.push(`A lesson in module "${moduleTitle}" has no title.`);
      if (l.objectives.length === 0) problems.push(`Lesson "${title}" has no learning objectives. Every lesson needs at least one.`);
      const objectives = l.objectives.slice(0, CURRICULUM_LIMITS.maxObjectivesPerLesson).map((o) => {
        const statement = clean(o.statement, 400);
        if (statement.length < 3) problems.push(`An objective in lesson "${title}" is empty.`);
        const slugs: string[] = [];
        for (const key of o.concepts) {
          const slug = ref(key);
          if (!slug) problems.push(`Objective "${statement}" refers to concept "${key}", which is not declared in "concepts".`);
          else if (!slugs.includes(slug)) slugs.push(slug);
        }
        if (o.concepts.length === 0) problems.push(`Objective "${statement}" in lesson "${title}" names no concepts.`);
        for (const slug of slugs) if (!firstTaught.has(slug)) firstTaught.set(slug, lessonIndex);
        return { statement, bloomLevel: o.bloom_level, conceptSlugs: slugs };
      });
      const estMinutes = clamp(l.est_minutes, CURRICULUM_LIMITS.minLessonMinutes, CURRICULUM_LIMITS.maxLessonMinutes);
      estimatedMinutes += estMinutes;
      lessonIndex++;
      return { title, kind: l.kind, estMinutes, objectives };
    });
    return { title: moduleTitle, summary: clean(m.summary, 1000) || null, milestone: Boolean(m.milestone), lessons };
  });

  // Assumed knowledge must not also be taught; taught concepts are not "assumed".
  for (const slug of assumed) if (firstTaught.has(slug)) assumed.delete(slug);

  // Prerequisites.
  const edges: Edge[] = [];
  const seen = new Set<string>();
  for (const p of draft.prerequisites) {
    const to = ref(p.concept);
    const from = ref(p.requires);
    if (!to || !from) {
      problems.push(`Prerequisite "${p.concept}" requires "${p.requires}": both must be declared in "concepts".`);
      continue;
    }
    if (to === from) continue;
    const id = `${from}>${to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({ from, to });
  }
  const cycle = findCycle(edges);
  if (cycle) problems.push(`Prerequisites form a cycle: ${cycle.join(' → ')}. A concept cannot (indirectly) require itself.`);

  for (const e of edges) {
    const dependentAt = firstTaught.get(e.to);
    const prerequisiteAt = firstTaught.get(e.from);
    if (dependentAt === undefined || assumed.has(e.from)) continue;
    if (prerequisiteAt === undefined) {
      problems.push(`"${e.to}" requires "${e.from}", but "${e.from}" is never taught. Teach it earlier or list it in assumed_prior_knowledge.`);
    } else if (prerequisiteAt > dependentAt) {
      problems.push(`"${e.to}" is taught before its prerequisite "${e.from}". Reorder the lessons so prerequisites come first.`);
    }
  }

  // Keep only concepts that are taught or assumed; drop unused declarations silently.
  const used = new Set([...firstTaught.keys(), ...assumed]);
  const levelFrom = clamp(draft.level_from, 0, 5);
  const levelTo = Math.max(levelFrom, clamp(draft.level_to, 0, 5));
  const title = clean(draft.title, 200);
  if (title.length < 3) problems.push('The path needs a title of at least 3 characters.');

  return {
    curriculum: {
      title,
      description: clean(draft.description, 2000) || null,
      levelFrom,
      levelTo,
      estimatedMinutes,
      concepts: [...concepts.values()].filter((c) => used.has(c.slug)),
      assumedSlugs: [...assumed],
      edges: edges.filter((e) => used.has(e.from) && used.has(e.to)),
      modules,
    },
    problems: [...new Set(problems)],
  };
}

/** Human-readable duration for path summaries, e.g. "4 h 30 min". */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
