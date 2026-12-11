// Next Best Action (F14, AI_SYSTEM §6.4, D-031). Pure and deterministic: candidate generators
// propose actions, a weighted scorer ranks them, and each carries a plain-language reason built from
// the learner's own data (never generated text). Weights are hand-set for v1 and logged with every
// recommendation so they can be tuned offline.
import { PASS_SCORE } from './assessments';
import type { ConceptSignal, Gap } from './gaps';

export const NEXT_ACTION_VERSION = 'nba-v1';

export const NEXT_ACTION_KINDS = ['continue_lesson', 'review_cards', 'remediate_concept', 'revisit_prerequisite', 'take_module_test'] as const;
export type NextActionKind = (typeof NEXT_ACTION_KINDS)[number];

export const NEXT_ACTION_WEIGHTS = {
  goal_alignment: 0.25,
  gap_severity: 0.3,
  blocking_factor: 0.25,
  due_pressure: 0.35,
  momentum: 0.1,
  time_fit: 0.1,
  novelty_balance: 0.05,
  deadline_pressure: 0.15,
  /** Subtracted, for actions that bring new material. */
  fatigue: -0.2,
} as const;
export type NextActionFeature = keyof typeof NEXT_ACTION_WEIGHTS;
export type NextActionFeatures = Record<NextActionFeature, number>;

/** A starting score per kind, so that with nothing else going on the next lesson comes first. */
const BASE: Record<NextActionKind, number> = {
  continue_lesson: 0.35,
  take_module_test: 0.35,
  revisit_prerequisite: 0.2,
  review_cards: 0.2,
  remediate_concept: 0.15,
};
/** Order when scores tie. */
const TIE_ORDER: Record<NextActionKind, number> = { revisit_prerequisite: 0, review_cards: 1, take_module_test: 2, continue_lesson: 3, remediate_concept: 4 };

const REVIEW_BATCH = 30;
const SECONDS_PER_CARD = 15;
const PRACTICE_MINUTES = 10;
const TEST_MINUTES = 15;
const FATIGUE_REVIEWS = 150;
const FATIGUE_LESSONS = 4;
/** At most this many remediation or prerequisite actions are proposed at once. */
const MAX_PER_GAP_KIND = 2;

export type NextActionTarget =
  | { kind: 'continue_lesson'; lessonId: string }
  | { kind: 'review_cards'; pathId: string }
  | { kind: 'remediate_concept'; conceptId: string; lessonId: string }
  | { kind: 'revisit_prerequisite'; conceptId: string; lessonId: string }
  | { kind: 'take_module_test'; moduleId: string };

export type NextAction = {
  /** Stable identity of the action (kind and target), for logging and React keys. */
  key: string;
  kind: NextActionKind;
  target: NextActionTarget;
  title: string;
  reason: string;
  minutes: number;
  score: number;
  features: NextActionFeatures;
};

export type NextActionInput = {
  now: Date;
  path: { id: string; goalAligned: boolean; targetDate: string | null; remainingMinutes: number };
  /** The learner's usual session length. */
  sessionMinutes: number;
  upcoming: { lessonId: string; title: string; moduleTitle: string; minutes: number; inProgress: boolean; startsModule: boolean } | null;
  cards: { due: number };
  /** Modules with every lesson read. */
  finishedModules: { id: string; title: string; justFinished: boolean; test: { attempts: number; bestScore: number | null; available: boolean } }[];
  /** Activity in the last 24 hours. */
  recent: { reviews: number; lessonsCompleted: number };
  gaps: Gap[];
  concepts: ConceptSignal[];
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DAY = 86_400_000;

/** How far behind a target date the remaining work is: 0 when it fits easily, 1 when overdue or far behind. */
export function deadlinePressure(input: { now: Date; targetDate: string | null; remainingMinutes: number; sessionMinutes: number }): number {
  if (!input.targetDate || input.remainingMinutes <= 0) return 0;
  const end = new Date(`${input.targetDate}T23:59:59Z`).getTime();
  const daysLeft = Math.ceil((end - input.now.getTime()) / DAY);
  if (daysLeft <= 0) return 1;
  const perDay = input.remainingMinutes / daysLeft;
  return clamp((perDay / Math.max(5, input.sessionMinutes) - 0.5) / 1.5);
}

function minutesPerDay(input: NextActionInput) {
  if (!input.path.targetDate) return null;
  const daysLeft = Math.ceil((new Date(`${input.path.targetDate}T23:59:59Z`).getTime() - input.now.getTime()) / DAY);
  return daysLeft > 0 ? Math.ceil(input.path.remainingMinutes / daysLeft) : null;
}

function results(c: ConceptSignal) {
  return `you got ${c.recent.correct} of your last ${plural(c.recent.total, 'answer')} on it right`;
}

/** Ranks what to do next: the first is "your next move", the rest are alternatives (at most three). */
export function rankNextActions(input: NextActionInput): NextAction[] {
  const concepts = new Map(input.concepts.map((c) => [c.id, c]));
  const fatigue = clamp(input.recent.reviews / FATIGUE_REVIEWS + input.recent.lessonsCompleted / FATIGUE_LESSONS);
  const deadline = deadlinePressure({ now: input.now, targetDate: input.path.targetDate, remainingMinutes: input.path.remainingMinutes, sessionMinutes: input.sessionMinutes });
  const goal = input.path.goalAligned ? 1 : 0.5;
  const timeFit = (minutes: number) => (minutes <= input.sessionMinutes ? 1 : clamp(input.sessionMinutes / minutes));
  const candidates: Omit<NextAction, 'score' | 'key'>[] = [];
  const features = (f: Partial<NextActionFeatures>): NextActionFeatures => ({
    goal_alignment: goal,
    gap_severity: 0,
    blocking_factor: 0,
    due_pressure: 0,
    momentum: 0,
    time_fit: 1,
    novelty_balance: 0.5,
    deadline_pressure: 0,
    fatigue: 0,
    ...f,
  });

  if (input.upcoming) {
    const u = input.upcoming;
    const perDay = minutesPerDay(input);
    const where = u.inProgress ? 'You’re partway through it.' : u.startsModule ? `It starts the next module, ${u.moduleTitle}.` : `It’s the next lesson in ${u.moduleTitle}.`;
    const pace = deadline >= 0.5 && perDay ? ` To finish by your target date you need about ${plural(perDay, 'minute')} a day.` : '';
    candidates.push({
      kind: 'continue_lesson',
      target: { kind: 'continue_lesson', lessonId: u.lessonId },
      title: `${u.inProgress ? 'Continue' : 'Start'} “${u.title}”`,
      reason: `${where} About ${u.minutes} min.${pace}`,
      minutes: u.minutes,
      features: features({
        momentum: u.inProgress ? 1 : input.recent.lessonsCompleted > 0 ? 0.7 : 0.4,
        time_fit: timeFit(u.minutes),
        novelty_balance: input.recent.reviews > 0 && input.recent.lessonsCompleted === 0 ? 1 : 0.5,
        deadline_pressure: deadline,
        fatigue,
      }),
    });
  }

  if (input.cards.due > 0) {
    const due = input.cards.due;
    const minutes = Math.max(1, Math.ceil((Math.min(due, REVIEW_BATCH) * SECONDS_PER_CARD) / 60));
    const fading = input.gaps.filter((g) => g.kind === 'decay').map((g) => concepts.get(g.conceptId)?.name).filter((n): n is string => Boolean(n));
    const fadingText = fading.length > 0 ? ` Your memory of ${fading.slice(0, 2).join(' and ')} is fading.` : '';
    candidates.push({
      kind: 'review_cards',
      target: { kind: 'review_cards', pathId: input.path.id },
      title: `Review ${plural(due, 'due card')}`,
      reason: `${due === 1 ? 'One flashcard is' : `${due} flashcards are`} due. Reviewing at the right time keeps them in memory longer.${fadingText}`,
      minutes,
      features: features({
        gap_severity: fading.length > 0 ? Math.max(...input.gaps.filter((g) => g.kind === 'decay').map((g) => g.severity)) : 0,
        due_pressure: clamp(due / REVIEW_BATCH),
        time_fit: timeFit(minutes),
        novelty_balance: input.recent.lessonsCompleted > 0 && input.recent.reviews === 0 ? 1 : 0.5,
      }),
    });
  }

  const prerequisiteGaps = input.gaps.filter((g) => g.kind === 'prerequisite').slice(0, MAX_PER_GAP_KIND);
  for (const g of prerequisiteGaps) {
    const c = concepts.get(g.conceptId);
    // A prerequisite taught in another path has nowhere to send the learner in this one.
    if (!c?.taughtIn || !g.blocks) continue;
    const lesson = c.taughtIn;
    const unopened = c.mastery === null;
    candidates.push({
      kind: 'revisit_prerequisite',
      target: { kind: 'revisit_prerequisite', conceptId: c.id, lessonId: lesson.lessonId },
      title: unopened ? `Read “${lesson.lessonTitle}” first` : `Revisit ${c.name}`,
      reason: unopened
        ? `“${g.blocks.title}” builds on ${c.name}, which you haven’t studied yet.`
        : `“${g.blocks.title}” builds on ${c.name}, and ${results(c)}.`,
      minutes: PRACTICE_MINUTES,
      features: features({ gap_severity: g.severity, blocking_factor: 1, time_fit: timeFit(PRACTICE_MINUTES) }),
    });
  }

  const directGaps = input.gaps.filter((g) => g.kind === 'direct').slice(0, MAX_PER_GAP_KIND);
  for (const g of directGaps) {
    const c = concepts.get(g.conceptId);
    if (!c?.taughtIn) continue;
    candidates.push({
      kind: 'remediate_concept',
      target: { kind: 'remediate_concept', conceptId: c.id, lessonId: c.taughtIn.lessonId },
      title: `Practise ${c.name}`,
      reason: `${capitalise(results(c))}. Going over “${c.taughtIn.lessonTitle}” again and retaking its quiz will help.`,
      minutes: PRACTICE_MINUTES,
      features: features({ gap_severity: g.severity, blocking_factor: g.hasDependents ? 0.5 : 0, time_fit: timeFit(PRACTICE_MINUTES) }),
    });
  }

  for (const m of input.finishedModules) {
    const passed = m.test.bestScore !== null && m.test.bestScore >= PASS_SCORE;
    if (passed || !m.test.available) continue;
    const reason =
      m.test.bestScore === null
        ? `You’ve read every lesson in this module. The test shows what stuck and updates your understanding.`
        : `Your best score so far is ${Math.round(m.test.bestScore * 100)}%. ${Math.round(PASS_SCORE * 100)}% counts as a pass.`;
    candidates.push({
      kind: 'take_module_test',
      target: { kind: 'take_module_test', moduleId: m.id },
      title: `Take the ${m.title} test`,
      reason,
      minutes: TEST_MINUTES,
      features: features({ momentum: m.justFinished ? 1 : 0.3, time_fit: timeFit(TEST_MINUTES), deadline_pressure: deadline * 0.5, fatigue }),
    });
  }

  return candidates
    .map((c) => ({ ...c, key: keyOf(c.target), score: round3(score(c.kind, c.features)) }))
    .sort((a, b) => b.score - a.score || TIE_ORDER[a.kind] - TIE_ORDER[b.kind])
    .slice(0, 4);
}

function score(kind: NextActionKind, f: NextActionFeatures) {
  let s = BASE[kind];
  for (const name of Object.keys(NEXT_ACTION_WEIGHTS) as NextActionFeature[]) s += NEXT_ACTION_WEIGHTS[name] * f[name];
  return s;
}

function keyOf(t: NextActionTarget): string {
  switch (t.kind) {
    case 'continue_lesson':
      return `continue_lesson:${t.lessonId}`;
    case 'review_cards':
      return `review_cards:${t.pathId}`;
    case 'remediate_concept':
    case 'revisit_prerequisite':
      return `${t.kind}:${t.conceptId}`;
    case 'take_module_test':
      return `take_module_test:${t.moduleId}`;
  }
}

/** The id the recommendation log stores for an action's target. */
export function targetIdOf(t: NextActionTarget): string {
  switch (t.kind) {
    case 'continue_lesson':
      return t.lessonId;
    case 'review_cards':
      return t.pathId;
    case 'remediate_concept':
    case 'revisit_prerequisite':
      return t.conceptId;
    case 'take_module_test':
      return t.moduleId;
  }
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
