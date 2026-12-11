import { describe, expect, it } from 'vitest';
import { addDays, localDay, streakLength, weekSummary, type StudyDay } from '../src/domain';

const day = (d: string, over: Partial<StudyDay> = {}): StudyDay => ({ day: d, seconds: 0, reviews: 0, answers: 0, lessonsCompleted: 0, ...over });

describe('study days', () => {
  it('uses the calendar day in the learner’s time zone', () => {
    const at = new Date('2026-12-19T02:30:00Z');
    expect(localDay(at, 'UTC')).toBe('2026-12-19');
    expect(localDay(at, 'America/Los_Angeles')).toBe('2026-12-18');
    expect(localDay(at, 'Asia/Tokyo')).toBe('2026-12-19');
    expect(localDay(at, 'Not/AZone')).toBe('2026-12-19');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('sums the last seven days against the weekly target', () => {
    const w = weekSummary(
      [day('2026-12-12', { seconds: 3600 }), day('2026-12-13', { seconds: 1200, reviews: 10 }), day('2026-12-15', { seconds: 30 }), day('2026-12-19', { seconds: 600, answers: 5, lessonsCompleted: 1 })],
      '2026-12-19',
      150,
    );
    expect(w.days.map((d) => d.day)).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
    expect(w.minutes).toBe(31); // 20 + 0.5 + 10, the 12th is outside the week
    expect(w.activeDays).toBe(2); // 30 seconds alone isn't a study day
    expect(w).toMatchObject({ targetMinutes: 150, reviews: 10, answers: 5, lessonsCompleted: 1 });
  });

  it('counts a streak through today, or through yesterday before today’s first session', () => {
    const days = [day('2026-12-16', { reviews: 1 }), day('2026-12-17', { seconds: 900 }), day('2026-12-18', { answers: 2 })];
    expect(streakLength(days, '2026-12-18')).toEqual({ days: 3, includesToday: true });
    expect(streakLength(days, '2026-12-19')).toEqual({ days: 3, includesToday: false });
    expect(streakLength(days, '2026-12-20')).toEqual({ days: 0, includesToday: false });
    expect(streakLength([...days, day('2026-12-14', { seconds: 4000 })], '2026-12-18').days).toBe(3);
  });
});
