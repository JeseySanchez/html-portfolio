import { z } from 'zod';
import { normalizeCurriculum, type CurriculumDraft, type NormalizedCurriculum } from './curriculum';
import { levelSchema } from './profile';

/**
 * A course (learning path) made from a notebook's sources (Research Lab R5, D-040). The course design
 * reads the chosen sources whole and assigns each lesson the passages it teaches from; each lesson is
 * then written from only those passages, with checked citations.
 */
export const COURSE = {
  /** Passages one lesson may be written from. */
  maxPassagesPerLesson: 12,
  focusMaxChars: 500,
  /** Without a focus, a course should use at least this share of the passages. */
  minCoverage: 0.3,
} as const;

export const courseRequestSchema = z
  .object({
    sourceIds: z.array(z.uuid()).min(1, 'Choose at least one source.').max(50),
    currentLevel: levelSchema,
    targetLevel: levelSchema,
    focus: z
      .string()
      .transform((v) => v.replace(/\s+/g, ' ').trim())
      .pipe(z.string().max(COURSE.focusMaxChars, `Keep the focus under ${COURSE.focusMaxChars} characters.`))
      .nullish()
      .transform((v) => v || null),
  })
  .refine((r) => r.targetLevel > r.currentLevel, { path: ['targetLevel'], message: 'Choose a target level above your current level.' });
export type CourseRequest = z.output<typeof courseRequestSchema>;

/** The course design the model returns: a curriculum whose lessons name their passages. */
export interface CourseDraft extends CurriculumDraft {
  modules: (CurriculumDraft['modules'][number] & { lessons: (CurriculumDraft['modules'][number]['lessons'][number] & { passages: number[] })[] })[];
}

export interface NormalizedCourse {
  curriculum: NormalizedCurriculum;
  /** 1-based passage numbers per lesson, by module then lesson (aligned with curriculum.modules). */
  passages: number[][][];
  problems: string[];
}

/**
 * Normalises a course design: the curriculum checks, then each lesson's passages. A lesson must name at
 * least one passage that exists; an exercise or review that names none practises the module's earlier
 * lessons, so it takes their passages. Without a focus, a design that leaves most of the sources unused
 * is sent back. Problems are phrased for the model (one repair round).
 */
export function normalizeNotebookCourse(draft: CourseDraft, passageCount: number, hasFocus: boolean): NormalizedCourse {
  const { curriculum, problems } = normalizeCurriculum(draft);
  const used = new Set<number>();
  const passages = curriculum.modules.map((m, mi) => {
    const earlier: number[] = [];
    return m.lessons.map((l, li) => {
      const raw = draft.modules[mi]!.lessons[li]!.passages ?? [];
      const valid: number[] = [];
      const invalid: number[] = [];
      for (const n of raw) {
        if (Number.isInteger(n) && n >= 1 && n <= passageCount) {
          if (!valid.includes(n)) valid.push(n);
        } else invalid.push(n);
      }
      if (invalid.length > 0) problems.push(`Lesson "${l.title}" names passages that don't exist (${invalid.slice(0, 5).join(', ')}); passages are numbered 1 to ${passageCount}.`);
      let chosen = valid.slice(0, COURSE.maxPassagesPerLesson);
      if (chosen.length === 0 && l.kind !== 'lesson') chosen = [...new Set(earlier)].slice(0, COURSE.maxPassagesPerLesson);
      if (chosen.length === 0) problems.push(`Lesson "${l.title}" names no passages. Every lesson lists the passages it teaches from.`);
      for (const n of chosen) {
        used.add(n);
        earlier.push(n);
      }
      return chosen;
    });
  });
  if (!hasFocus && passageCount >= 4 && used.size / passageCount < COURSE.minCoverage) {
    problems.push(`The lessons use only ${used.size} of the ${passageCount} passages. Cover the main content of all the sources.`);
  }
  return { curriculum, passages, problems: [...new Set(problems)] };
}
