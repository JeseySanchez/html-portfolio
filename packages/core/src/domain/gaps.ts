// Gap detection (F14, AI_SYSTEM §6.3, D-031). Pure: concept signals and prerequisite edges in,
// gaps out. Misconception gaps come later (P4).
import type { ConceptState } from './mastery';

export const GAPS = {
  /** Below this current mastery a concept counts as a gap. */
  threshold: 0.6,
  /** A direct gap needs at least this much evidence (or repeated failures). */
  minEvidence: 3,
  /** This many wrong answers among the last five is a gap whatever the average says. */
  recentFailures: 2,
  /** How far back along prerequisite edges an upcoming lesson's concepts are checked. */
  prerequisiteDepth: 3,
  /** A mastered concept whose cards are recalled with less than this probability is fading. */
  decayRetrievability: 0.75,
} as const;

export type ConceptSignal = {
  id: string;
  name: string;
  /** Where this path teaches the concept first; null when the path doesn't teach it (an entry prerequisite). */
  taughtIn: { lessonId: string; lessonTitle: string; order: number } | null;
  state: ConceptState;
  /** Current mastery (recomputed for today); null without evidence. */
  mastery: number | null;
  evidenceCount: number;
  /** Results of the last five graded items. */
  recent: { correct: number; total: number };
  /** Mean predicted recall of the concept's reviewed flashcards; null without any. */
  retrievability: number | null;
};

export type Gap = {
  kind: 'direct' | 'prerequisite' | 'decay';
  conceptId: string;
  /** 0–1: how far below where it should be. */
  severity: number;
  /** For prerequisite gaps: the upcoming lesson it blocks. */
  blocks: { lessonId: string; title: string } | null;
  /** True when later concepts in the path build on it. */
  hasDependents: boolean;
};

export type UpcomingLesson = { lessonId: string; title: string; conceptIds: string[] };

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** How badly a concept with evidence is going: shortfall below the threshold and share of recent misses. */
export function gapSeverity(c: Pick<ConceptSignal, 'mastery' | 'recent'>): number {
  const shortfall = c.mastery === null ? 0 : Math.max(0, GAPS.threshold - c.mastery) / GAPS.threshold;
  const failRate = c.recent.total === 0 ? 0 : (c.recent.total - c.recent.correct) / c.recent.total;
  return clamp(0.5 * shortfall + 0.5 * failRate);
}

/** A practised concept that is going badly. */
export function isDirectGap(c: ConceptSignal): boolean {
  if (c.state !== 'practicing' && c.state !== 'proficient') return false;
  const failures = c.recent.total - c.recent.correct;
  return (c.mastery !== null && c.mastery < GAPS.threshold && c.evidenceCount >= GAPS.minEvidence) || failures >= GAPS.recentFailures;
}

/**
 * Whether a prerequisite blocks a lesson that builds on it: it was practised and is weak, or this
 * path teaches it in a lesson the learner hasn't opened. A concept only read about ("introduced")
 * doesn't block, and an entry prerequisite with no evidence is assumed known (no diagnostic yet).
 */
export function blocksAsPrerequisite(c: ConceptSignal): boolean {
  if (c.mastery !== null) return c.mastery < GAPS.threshold;
  return c.state === 'unseen' && c.taughtIn !== null;
}

/** Prerequisites of these concepts, up to `depth` edges back. Edges run prerequisite → dependent. */
export function prerequisitesOf(conceptIds: string[], edges: { from: string; to: string }[], depth: number = GAPS.prerequisiteDepth): Set<string> {
  const into = new Map<string, string[]>();
  for (const e of edges) into.set(e.to, [...(into.get(e.to) ?? []), e.from]);
  const start = new Set(conceptIds);
  const found = new Set<string>();
  let frontier = [...start];
  for (let level = 0; level < depth && frontier.length > 0; level++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const p of into.get(id) ?? []) {
        if (start.has(p) || found.has(p)) continue;
        found.add(p);
        next.push(p);
      }
    }
    frontier = next;
  }
  return found;
}

/**
 * All gaps, most severe first, at most one per concept (prerequisite > direct > decay).
 */
export function detectGaps(input: { concepts: ConceptSignal[]; edges: { from: string; to: string }[]; upcoming: UpcomingLesson | null }): Gap[] {
  const byId = new Map(input.concepts.map((c) => [c.id, c]));
  const dependents = new Set(input.edges.map((e) => e.from));
  const gaps = new Map<string, Gap>();

  if (input.upcoming) {
    for (const id of prerequisitesOf(input.upcoming.conceptIds, input.edges)) {
      const c = byId.get(id);
      if (!c || !blocksAsPrerequisite(c)) continue;
      const severity = c.mastery === null ? 0.6 : Math.max(0.3, gapSeverity(c));
      gaps.set(id, { kind: 'prerequisite', conceptId: id, severity, blocks: { lessonId: input.upcoming.lessonId, title: input.upcoming.title }, hasDependents: true });
    }
  }
  for (const c of input.concepts) {
    if (gaps.has(c.id)) continue;
    if (isDirectGap(c)) {
      gaps.set(c.id, { kind: 'direct', conceptId: c.id, severity: gapSeverity(c), blocks: null, hasDependents: dependents.has(c.id) });
    } else if (c.state === 'mastered' && c.retrievability !== null && c.retrievability < GAPS.decayRetrievability) {
      gaps.set(c.id, { kind: 'decay', conceptId: c.id, severity: clamp((0.9 - c.retrievability) / 0.4), blocks: null, hasDependents: dependents.has(c.id) });
    }
  }
  const order = { prerequisite: 0, direct: 1, decay: 2 } as const;
  return [...gaps.values()].sort((a, b) => order[a.kind] - order[b.kind] || b.severity - a.severity);
}
