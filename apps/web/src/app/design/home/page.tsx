import { rankNextActions, weekSummary, streakLength, type StudyDay } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { PathsList, ResumeLesson, ReviewsPanel } from '@/components/home/panels';
import { WeekPanel } from '@/components/home/week';
import { NextMoves } from '@/components/next-moves/next-moves';
import type { HomeView } from '@/lib/home-types';

export const metadata = { title: 'Home' };

// Fixed data for the Learning Home panels, summarised by the real domain functions.
// ?view=active (default) | new (nothing studied yet, no cards).

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = new Date('2026-12-19T09:00:00Z');
const today = '2026-12-19';
const days: StudyDay[] = [
  { day: '2026-12-13', seconds: 1500, reviews: 12, answers: 0, lessonsCompleted: 1 },
  { day: '2026-12-14', seconds: 0, reviews: 0, answers: 0, lessonsCompleted: 0 },
  { day: '2026-12-15', seconds: 2700, reviews: 20, answers: 5, lessonsCompleted: 1 },
  { day: '2026-12-16', seconds: 600, reviews: 8, answers: 0, lessonsCompleted: 0 },
  { day: '2026-12-17', seconds: 3300, reviews: 15, answers: 10, lessonsCompleted: 2 },
  { day: '2026-12-18', seconds: 1200, reviews: 9, answers: 0, lessonsCompleted: 0 },
];

const active: HomeView = {
  resume: { lessonId: id(21), lessonTitle: 'Reading a histogram', pathId: id(2), pathTitle: 'Statistics for everyday decisions', percent: 40, minutesLeft: 9 },
  reviews: { due: 14, newCards: 6, total: 52, nextDue: now },
  paths: [
    { id: id(2), title: 'Statistics for everyday decisions', goalId: id(9), completed: 7, total: 18, due: 14, nextLesson: { id: id(22), title: 'Spread and variance' } },
    { id: id(3), title: 'Spanish for travel', goalId: null, completed: 12, total: 12, due: 0, nextLesson: null },
  ],
  week: weekSummary(days, today, 180),
  streak: streakLength(days, today),
};
const fresh: HomeView = {
  resume: null,
  reviews: { due: 0, newCards: 0, total: 0, nextDue: null },
  paths: [{ id: id(2), title: 'Statistics for everyday decisions', goalId: id(9), completed: 0, total: 18, due: 0, nextLesson: { id: id(20), title: 'What a statistic is' } }],
  week: weekSummary([], today, 180),
  streak: streakLength([], today),
};

export default async function HomeDesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const isNew = (await searchParams).view === 'new';
  const home = isNew ? fresh : active;
  const path = home.paths[0]!;
  const moves = {
    path: { id: path.id, title: path.title },
    actions: rankNextActions({
      now,
      path: { id: path.id, goalAligned: true, targetDate: null, remainingMinutes: 200 },
      sessionMinutes: 25,
      upcoming: { lessonId: path.nextLesson!.id, title: path.nextLesson!.title, moduleTitle: 'Describing data', minutes: 15, inProgress: false, startsModule: false },
      cards: { due: home.reviews.due },
      finishedModules: [],
      recent: { reviews: 0, lessonsCompleted: 0 },
      gaps: [],
      concepts: [],
    }),
    gaps: [],
    complete: false,
  };
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="mb-6 text-3xl font-semibold">Home</h1>
      <NextMoves view={moves} />
      {home.resume && (
        <div className="mt-4">
          <ResumeLesson resume={home.resume} />
        </div>
      )}
      <div className="mt-10 grid items-start gap-4 md:grid-cols-[3fr_2fr]">
        <WeekPanel week={home.week} streak={home.streak} />
        <ReviewsPanel reviews={home.reviews} now={now.getTime()} />
      </div>
      <div className="mt-10">
        <PathsList paths={home.paths} />
      </div>
    </main>
  );
}
