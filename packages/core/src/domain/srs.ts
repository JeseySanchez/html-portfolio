import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';

// Spaced repetition (F11, AI_SYSTEM §6.1, D-030): a thin wrapper around ts-fsrs (FSRS-6 with its
// published default weights). The rest of the app sees only this interface, so the algorithm,
// its parameters or a per-learner optimiser can change without touching services or UI.
//
// Server-only: not exported from the domain index, so the browser bundle never includes ts-fsrs.

export const SRS = {
  /** Probability of recalling a card when it comes due. Higher means more reviews. */
  desiredRetention: 0.9,
  maximumIntervalDays: 3650,
  learningSteps: ['1m', '10m'] as const,
  relearningSteps: ['10m'] as const,
} as const;

export type ReviewRating = 1 | 2 | 3 | 4;
export const RATING_LABEL: Record<ReviewRating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

/** The stored memory state of a card (card_schedules). */
export type StoredSchedule = {
  state: number;
  due_at: Date;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  last_review_at: Date | null;
};

export type NextSchedule = {
  state: number;
  dueAt: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  lastReviewAt: Date;
};

const scheduler = fsrs(
  generatorParameters({
    request_retention: SRS.desiredRetention,
    maximum_interval: SRS.maximumIntervalDays,
    enable_fuzz: true,
    enable_short_term: true,
    learning_steps: [...SRS.learningSteps],
    relearning_steps: [...SRS.relearningSteps],
  }),
);

function toCard(s: StoredSchedule, now: Date): Card {
  if (s.state === State.New) return createEmptyCard(now);
  return {
    due: s.due_at,
    stability: Number(s.stability),
    difficulty: Number(s.difficulty),
    elapsed_days: s.elapsed_days,
    scheduled_days: s.scheduled_days,
    learning_steps: s.learning_steps,
    reps: s.reps,
    lapses: s.lapses,
    state: s.state as State,
    last_review: s.last_review_at ?? undefined,
  };
}

function fromCard(c: Card, now: Date): NextSchedule {
  return {
    state: c.state,
    dueAt: c.due,
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: Math.max(0, Math.round(c.elapsed_days)),
    scheduledDays: Math.max(0, Math.round(c.scheduled_days)),
    learningSteps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    lastReviewAt: c.last_review ?? now,
  };
}

/** The new memory state after rating a card now. Never mutates the input. */
export function reviewSchedule(s: StoredSchedule, rating: ReviewRating, now: Date): NextSchedule {
  const { card } = scheduler.next(toCard(s, now), now, rating as Grade);
  return fromCard(card, now);
}

/** When the card would next be due for each rating, as shown on the rating buttons. */
export function previewIntervals(s: StoredSchedule, now: Date): Record<ReviewRating, { dueAt: Date; label: string }> {
  const preview = scheduler.repeat(toCard(s, now), now);
  const out = {} as Record<ReviewRating, { dueAt: Date; label: string }>;
  for (const r of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const) {
    const due = preview[r].card.due;
    out[r as ReviewRating] = { dueAt: due, label: formatInterval(due.getTime() - now.getTime()) };
  }
  return out;
}

/** Predicted probability of recalling the card now (0–1); null for a card never reviewed. */
export function retrievability(s: StoredSchedule, now: Date): number | null {
  if (s.state === State.New) return null;
  return scheduler.get_retrievability(toCard(s, now), now, false);
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "1 min", "10 min", "3 h", "4 days", "2.5 mo", "1.2 yr". */
export function formatInterval(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MIN))} min`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} h`;
  const days = ms / DAY;
  if (days < 30) {
    const d = Math.round(days);
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (days < 365) return `${trim1(days / 30)} mo`;
  return `${trim1(days / 365)} yr`;
}
const trim1 = (n: number) => (Math.round(n * 10) / 10).toString();
