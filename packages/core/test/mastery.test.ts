import { describe, expect, it } from 'vitest';
import { estimateMastery, MASTERY, responseWeight, type Evidence } from '../src/domain';

const now = new Date('2026-12-20T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
const quiz = (outcome: number, days = 0, weight = 1): Evidence => ({ type: 'assessment', outcome, weight, occurredAt: daysAgo(days) });
const card = (outcome: number, days = 0): Evidence => ({ type: 'retrieval', outcome, weight: 0.6, occurredAt: daysAgo(days) });

describe('mastery estimate', () => {
  it('has no estimate without evidence', () => {
    expect(estimateMastery([], now)).toBeNull();
  });

  it('shrinks thin evidence towards a low prior', () => {
    const one = estimateMastery([quiz(1)], now)!;
    expect(one.mastery).toBeCloseTo((MASTERY.prior * MASTERY.priorWeight + 1) / (MASTERY.priorWeight + 1), 3);
    expect(one.state).toBe('practicing');
    expect(one.confidence).toBeCloseTo(0.5, 3);
  });

  it('becomes proficient with several correct answers, but not mastered with one kind of evidence', () => {
    const e = estimateMastery([quiz(1, 3), quiz(1, 2), quiz(1, 1), quiz(1, 0), quiz(1, 0)], now)!;
    expect(e.state).toBe('proficient');
    expect(e.explain.summary).toMatch(/^Proficient: 5 of your last 5 answers were right/);
    expect(e.explain.missing).toContain('practice in a second way, such as flashcards');
  });

  it('needs two kinds of evidence and a delayed recall for mastered', () => {
    const sameDay = [quiz(1), quiz(1), quiz(1), quiz(1), quiz(1), quiz(1), card(1), card(1), card(1), card(1)];
    expect(estimateMastery(sameDay, now)!.state).toBe('proficient');
    const spread = [quiz(1, 5), quiz(1, 5), quiz(1, 4), quiz(1, 4), quiz(1, 3), quiz(1, 3), card(1, 2), card(1, 1), card(1, 1), card(1, 0)];
    const e = estimateMastery(spread, now)!;
    expect(e.state).toBe('mastered');
    expect(e.explain.missing).toEqual([]);
    expect(e.evidenceTypes).toBe(3);
  });

  it('weights recent evidence more than old evidence', () => {
    const recentFail = estimateMastery([quiz(1, 120), quiz(1, 120), quiz(1, 120), quiz(0, 0), quiz(0, 0)], now)!;
    const oldFail = estimateMastery([quiz(0, 120), quiz(0, 120), quiz(1, 0), quiz(1, 0), quiz(1, 0)], now)!;
    expect(oldFail.mastery).toBeGreaterThan(recentFail.mastery);
  });

  it('marks a drop from a higher state as needing review', () => {
    const e = estimateMastery([quiz(1, 2), quiz(0, 0), quiz(0, 0)], now, { previousState: 'proficient' })!;
    expect(e.state).toBe('practicing');
    expect(e.explain.needsReview).toBe(true);
  });

  it('scales by predicted recall when a memory model exists', () => {
    const base = estimateMastery([quiz(1), quiz(1)], now)!;
    const faded = estimateMastery([quiz(1), quiz(1)], now, { retrievability: 0.5 })!;
    expect(faded.mastery).toBeCloseTo(base.mastery * 0.5, 2);
    expect(faded.explain.summary).toMatch(/fading/);
  });
});

describe('response weight', () => {
  it('depends on difficulty, grader and quick repeats', () => {
    expect(responseWeight({ difficulty: 2, grader: 'auto', repeated: false })).toBe(1);
    expect(responseWeight({ difficulty: 3, grader: 'auto', repeated: false })).toBe(1.2);
    expect(responseWeight({ difficulty: 1, grader: 'ai', repeated: false })).toBe(0.64);
    expect(responseWeight({ difficulty: 2, grader: 'auto', repeated: true })).toBe(0.25);
  });
});
