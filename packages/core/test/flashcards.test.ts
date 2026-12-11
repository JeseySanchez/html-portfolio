import { describe, expect, it } from 'vitest';
import { cardInputSchema, clozeParts, normalizeFlashcards, RATING_OUTCOME } from '../src/domain';
import { formatInterval, previewIntervals, retrievability, reviewSchedule, type StoredSchedule } from '../src/domain/srs';

const t0 = new Date('2026-12-10T09:00:00Z');
const NEW: StoredSchedule = {
  state: 0,
  due_at: t0,
  stability: 0,
  difficulty: 0,
  elapsed_days: 0,
  scheduled_days: 0,
  learning_steps: 0,
  reps: 0,
  lapses: 0,
  last_review_at: null,
};
const store = (n: ReturnType<typeof reviewSchedule>): StoredSchedule => ({
  state: n.state,
  due_at: n.dueAt,
  stability: n.stability,
  difficulty: n.difficulty,
  elapsed_days: n.elapsedDays,
  scheduled_days: n.scheduledDays,
  learning_steps: n.learningSteps,
  reps: n.reps,
  lapses: n.lapses,
  last_review_at: n.lastReviewAt,
});
const minutes = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;

describe('cloze cards', () => {
  it('finds exactly one hidden part', () => {
    expect(clozeParts('The {{median}} is the middle value.')).toEqual({ before: 'The ', hidden: 'median', after: ' is the middle value.' });
    expect(clozeParts('No hidden part')).toBeNull();
    expect(clozeParts('{{Two}} hidden {{parts}}')).toBeNull();
    expect(clozeParts('Empty {{ }} part')).toBeNull();
  });
});

describe('card input', () => {
  it('needs an answer on basic cards and a hidden part on cloze cards', () => {
    expect(cardInputSchema.parse({ front: '  What is the mean?\r\n', back: ' The average ' })).toEqual({ type: 'basic', front: 'What is the mean?', back: 'The average' });
    expect(cardInputSchema.safeParse({ type: 'basic', front: 'Q', back: '  ' }).success).toBe(false);
    expect(cardInputSchema.parse({ type: 'cloze', front: 'The {{mean}} adds and divides.' })).toEqual({ type: 'cloze', front: 'The {{mean}} adds and divides.', back: '' });
    expect(cardInputSchema.safeParse({ type: 'cloze', front: 'No braces' }).success).toBe(false);
    expect(cardInputSchema.safeParse({ type: 'basic', front: 'x'.repeat(1001), back: 'a' }).success).toBe(false);
  });
});

describe('AI card validation', () => {
  const card = (front: string, keys = ['mean'], type: 'basic' | 'cloze' = 'basic', back = 'An answer') => ({ type, front, back, concept_keys: keys });

  it('drops invalid, duplicate and untagged cards but keeps the rest', () => {
    const result = normalizeFlashcards(
      {
        cards: [
          card('What is the mean?'),
          card('what is   the MEAN?'), // duplicate
          card('Old question'), // the learner already has it
          card('The {{median}} is the middle.', ['median'], 'cloze', ''),
          card('Broken cloze', ['mean'], 'cloze', ''),
          card('Unknown key?', ['nope']),
          card('Why divide by n?', ['mean', 'nope']),
        ],
      },
      { conceptKeys: ['mean', 'median'], existingFronts: ['Old question'], minCards: 3 },
    );
    expect(result.cards.map((c) => c.front)).toEqual(['What is the mean?', 'The {{median}} is the middle.', 'Why divide by n?']);
    expect(result.cards[2]!.conceptKeys).toEqual(['mean']);
    expect(result.problems).toHaveLength(4);
    expect(result.ok).toBe(true);
    expect(normalizeFlashcards({ cards: [card('Only one?')] }, { conceptKeys: ['mean'], existingFronts: [], minCards: 2 }).ok).toBe(false);
  });
});

describe('scheduler', () => {
  it('previews an interval for each rating, growing from Again to Easy', () => {
    const p = previewIntervals(NEW, t0);
    expect(p[1].label).toBe('1 min');
    expect(p[3].label).toBe('10 min');
    const order = [1, 2, 3, 4].map((r) => p[r as 1].dueAt.getTime());
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('moves a new card through learning steps into review, and a lapse into relearning', () => {
    const first = reviewSchedule(NEW, 3, t0); // Good: second learning step
    expect(first.state).toBe(1);
    expect(minutes(t0, first.dueAt)).toBeCloseTo(10, 0);
    expect(first.reps).toBe(1);

    const t1 = first.dueAt;
    const graduated = reviewSchedule(store(first), 3, t1);
    expect(graduated.state).toBe(2);
    expect(graduated.scheduledDays).toBeGreaterThanOrEqual(1);

    const t2 = graduated.dueAt;
    const lapse = reviewSchedule(store(graduated), 1, t2);
    expect(lapse.state).toBe(3);
    expect(lapse.lapses).toBe(1);
    expect(lapse.stability).toBeLessThan(graduated.stability);
  });

  it('is deterministic for the same card and time, and never mutates its input', () => {
    const input = { ...NEW };
    expect(reviewSchedule(input, 4, t0)).toEqual(reviewSchedule(input, 4, t0));
    expect(input).toEqual(NEW);
  });

  it('predicts recall that fades over time', () => {
    expect(retrievability(NEW, t0)).toBeNull();
    const reviewed = store(reviewSchedule(store(reviewSchedule(NEW, 3, t0)), 3, new Date(t0.getTime() + 10 * 60_000)));
    const soon = retrievability(reviewed, new Date(t0.getTime() + 86_400_000))!;
    const later = retrievability(reviewed, new Date(t0.getTime() + 60 * 86_400_000))!;
    expect(soon).toBeGreaterThan(later);
    expect(later).toBeGreaterThan(0);
    expect(soon).toBeLessThanOrEqual(1);
  });

  it('formats intervals for the rating buttons', () => {
    expect(formatInterval(30_000)).toBe('1 min');
    expect(formatInterval(10 * 60_000)).toBe('10 min');
    expect(formatInterval(5 * 3_600_000)).toBe('5 h');
    expect(formatInterval(86_400_000)).toBe('1 day');
    expect(formatInterval(12 * 86_400_000)).toBe('12 days');
    expect(formatInterval(75 * 86_400_000)).toBe('2.5 mo');
    expect(formatInterval(800 * 86_400_000)).toBe('2.2 yr');
  });

  it('turns ratings into retrieval outcomes', () => {
    expect(RATING_OUTCOME).toEqual({ 1: 0, 2: 0.6, 3: 1, 4: 1 });
  });
});
