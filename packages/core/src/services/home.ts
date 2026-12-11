import { asUser, curriculum, flashcards, lessons, profiles, study } from '@lumen/db';
import { addDays, localDay, orderLessons, STUDY, streakLength, weekSummary, type WeekSummary } from '../domain';
import type { ServiceContext } from './context';

// Learning Home (F15): what the learner was doing, what's due, their paths and their week. The next
// move itself comes from nextMovesService (F14).

export type HomeView = {
  /** The lesson the learner was partway through most recently. */
  resume: { lessonId: string; lessonTitle: string; pathId: string; pathTitle: string; percent: number; minutesLeft: number } | null;
  reviews: { due: number; newCards: number; total: number; nextDue: Date | null };
  paths: { id: string; title: string; goalId: string | null; completed: number; total: number; due: number; nextLesson: { id: string; title: string } | null }[];
  week: WeekSummary;
  /** Only when the learner has gamification on. */
  streak: { days: number; includesToday: boolean } | null;
};

export async function getHome(ctx: ServiceContext, userId: string): Promise<HomeView> {
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    const [profile, prefs, active, decks, notebookDecks, resume] = await Promise.all([
      profiles.getProfile(tx, userId),
      profiles.getPreferences(tx, userId),
      curriculum.listPaths(tx, userId, ['active']),
      flashcards.deckCounts(tx, userId, now),
      flashcards.notebookDeckCounts(tx, userId, now),
      lessons.latestInProgress(tx, userId),
    ]);
    const today = localDay(now, profile?.timezone ?? 'UTC');
    const streakOn = prefs?.gamification_enabled ?? false;
    const days = await study.listDays(tx, userId, addDays(today, streakOn ? -STUDY.streakLookbackDays : -6), today);

    const paths = await Promise.all(
      active.map(async (p) => {
        const tree = await curriculum.getPathTree(tx, p.id);
        const ordered = tree ? orderLessons(tree.modules) : [];
        const done = new Set((await lessons.listPathProgress(tx, userId, p.id)).filter((r) => r.status === 'completed').map((r) => r.lesson_id));
        const next = ordered.find((l) => !done.has(l.id));
        return {
          id: p.id,
          title: p.title,
          goalId: p.goal_id,
          completed: ordered.filter((l) => done.has(l.id)).length,
          total: ordered.length,
          due: decks.find((d) => d.pathId === p.id)?.due ?? 0,
          nextLesson: next ? { id: next.id, title: next.title } : null,
        };
      }),
    );
    // Paths that are active, and every notebook with cards from its sources (one review queue, R4b).
    const activeDecks = [...decks.filter((d) => paths.some((p) => p.id === d.pathId)), ...notebookDecks];
    const nextDues = activeDecks.map((d) => d.nextDue).filter((d): d is Date => d !== null);

    return {
      resume: resume
        ? {
            lessonId: resume.lesson_id,
            lessonTitle: resume.lesson_title,
            pathId: resume.path_id,
            pathTitle: resume.path_title,
            percent: Math.round(Number(resume.last_position) * 100),
            minutesLeft: Math.max(1, Math.round(resume.est_minutes * (1 - Number(resume.last_position)))),
          }
        : null,
      reviews: {
        due: activeDecks.reduce((n, d) => n + d.due, 0),
        newCards: activeDecks.reduce((n, d) => n + d.newCards, 0),
        total: activeDecks.reduce((n, d) => n + d.total, 0),
        nextDue: nextDues.length > 0 ? new Date(Math.min(...nextDues.map((d) => d.getTime()))) : null,
      },
      paths,
      week: weekSummary(days, today, prefs?.weekly_minutes_target ?? 0),
      streak: streakOn ? streakLength(days, today) : null,
    };
  });
}
