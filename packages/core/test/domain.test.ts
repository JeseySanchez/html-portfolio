import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  goalInputSchema,
  normalizeGoalSuggestion,
  onboardingInputSchema,
  quotaPeriodStart,
  todayIn,
} from '../src/domain';

const today = '2026-12-10';
const validGoal = { title: 'Learn statistics', currentLevel: '0', targetLevel: '3', deadline: '' };

describe('goalInputSchema', () => {
  it('accepts a valid goal and normalises empty optionals to null', () => {
    const r = goalInputSchema(today).parse(validGoal);
    expect(r).toMatchObject({ title: 'Learn statistics', currentLevel: 0, targetLevel: 3, deadline: null, subjectId: null, description: null });
  });
  it('rejects a target below the current level', () => {
    const r = goalInputSchema(today).safeParse({ ...validGoal, currentLevel: 4, targetLevel: 2 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['targetLevel']);
  });
  it('rejects past deadlines and accepts today', () => {
    expect(goalInputSchema(today).safeParse({ ...validGoal, deadline: '2026-12-09' }).success).toBe(false);
    expect(goalInputSchema(today).safeParse({ ...validGoal, deadline: '2026-12-10' }).success).toBe(true);
  });
  it('rejects too-short titles after trimming', () => {
    expect(goalInputSchema(today).safeParse({ ...validGoal, title: '  ab  ' }).success).toBe(false);
  });
});

describe('onboardingInputSchema', () => {
  const base = { displayName: 'Ada', timezone: 'Europe/London', isAdult: true, explanationStyle: 'balanced', weeklyMinutesTarget: 120, sessionLengthMin: 25, gamificationEnabled: true, goal: validGoal };
  it('requires positive adult attestation', () => {
    expect(onboardingInputSchema(today).safeParse(base).success).toBe(true);
    expect(onboardingInputSchema(today).safeParse({ ...base, isAdult: false }).success).toBe(false);
  });
  it('rejects unknown time zones', () => {
    expect(onboardingInputSchema(today).safeParse({ ...base, timezone: 'Mars/Olympus' }).success).toBe(false);
  });
});

describe('todayIn / quotaPeriodStart', () => {
  it('computes the local date in a time zone', () => {
    const now = new Date('2026-12-10T23:30:00Z');
    expect(todayIn('UTC', now)).toBe('2026-12-10');
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-12-11');
    expect(todayIn('Invalid/Zone', now)).toBe('2026-12-10');
  });
  it('returns the first day of the UTC month', () => {
    expect(quotaPeriodStart(new Date('2026-02-28T12:00:00Z'))).toBe('2026-02-01');
  });
});

describe('normalizeGoalSuggestion', () => {
  const slugs = new Set(['mathematics']);
  it('drops invented subject slugs and clamps levels', () => {
    const s = normalizeGoalSuggestion(
      { title: 'Stats', summary: 's', subject_slug: 'made-up', current_level: 9, target_level: -3, first_milestones: ['a', ' ', 'b', 'c', 'd', 'e'], clarifying_question: null },
      slugs,
    );
    expect(s.subjectSlug).toBeNull();
    expect(s.currentLevel).toBe(5);
    expect(s.targetLevel).toBe(5);
    expect(s.milestones).toEqual(['a', 'b', 'c', 'd']);
  });
  it('always yields valid levels with target ≥ current (property)', () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), fc.string(), (cur, tgt, title) => {
        const s = normalizeGoalSuggestion({ title, summary: '', subject_slug: 'mathematics', current_level: cur, target_level: tgt, first_milestones: [], clarifying_question: null }, slugs);
        return Number.isInteger(s.currentLevel) && s.currentLevel >= 0 && s.targetLevel <= 5 && s.targetLevel >= s.currentLevel && s.title.length >= 3 && s.title.length <= 120;
      }),
    );
  });
});
