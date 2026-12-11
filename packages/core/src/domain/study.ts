// Study time, days and streaks (F15, D-032). Pure; days are calendar days in the learner's time zone.

export const STUDY = {
  /** Seconds of reading or reviewing that make a day count as a study day (any review, answer or finished lesson also does). */
  activeDaySeconds: 60,
  /** One flashcard review adds at most this much time (a card left open isn't study). */
  maxReviewSeconds: 120,
  /** One test or quiz attempt adds at most this much time. */
  maxAttemptSeconds: 30 * 60,
  /** How far back a streak is counted. */
  streakLookbackDays: 365,
} as const;

export type StudyDay = { day: string; seconds: number; reviews: number; answers: number; lessonsCompleted: number };

/** The calendar day (YYYY-MM-DD) of `at` in `timeZone`; UTC if the zone isn't known. */
export function localDay(at: Date, timeZone: string): string {
  const format = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  try {
    return format(timeZone);
  } catch {
    return format('UTC');
  }
}

/** `day` moved by `n` calendar days. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isActiveDay(d: StudyDay): boolean {
  return d.seconds >= STUDY.activeDaySeconds || d.reviews > 0 || d.answers > 0 || d.lessonsCompleted > 0;
}

/**
 * Consecutive study days ending today, or ending yesterday when today has nothing yet (so the
 * streak isn't shown as broken in the morning).
 */
export function streakLength(days: StudyDay[], today: string): { days: number; includesToday: boolean } {
  const active = new Set(days.filter(isActiveDay).map((d) => d.day));
  const includesToday = active.has(today);
  let cursor = includesToday ? today : addDays(today, -1);
  let n = 0;
  while (active.has(cursor) && n < STUDY.streakLookbackDays) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return { days: n, includesToday };
}

export type WeekSummary = {
  /** The last seven days, oldest first, ending today. */
  days: { day: string; minutes: number; active: boolean }[];
  minutes: number;
  targetMinutes: number;
  activeDays: number;
  reviews: number;
  answers: number;
  lessonsCompleted: number;
};

/** The last seven days (rolling, ending today) against the weekly target. */
export function weekSummary(days: StudyDay[], today: string, targetMinutes: number): WeekSummary {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => {
    const d = byDay.get(day);
    return { day, seconds: d?.seconds ?? 0, minutes: Math.round((d?.seconds ?? 0) / 60), active: d ? isActiveDay(d) : false, d };
  });
  const inWeek = week.map((w) => w.d).filter((d): d is StudyDay => Boolean(d));
  return {
    days: week.map(({ day, minutes, active }) => ({ day, minutes, active })),
    minutes: Math.round(week.reduce((n, w) => n + w.seconds, 0) / 60),
    targetMinutes,
    activeDays: week.filter((w) => w.active).length,
    reviews: inWeek.reduce((n, d) => n + d.reviews, 0),
    answers: inWeek.reduce((n, d) => n + d.answers, 0),
    lessonsCompleted: inWeek.reduce((n, d) => n + d.lessonsCompleted, 0),
  };
}
