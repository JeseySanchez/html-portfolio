import { detectGaps, rankNextActions, type ConceptSignal, type NextActionInput } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { NextMoves } from '@/components/next-moves/next-moves';
import type { NextMovesView } from '@/lib/next-move-types';

export const metadata = { title: 'Your next move' };

// Fixed learner data, ranked by the real scorer. ?view=gap | lesson | review | complete.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = new Date('2026-12-18T09:00:00Z');
const PATH = id(2);
const concept = (n: number, name: string, lessonTitle: string, over: Partial<ConceptSignal>): ConceptSignal => ({
  id: id(n),
  name,
  taughtIn: { lessonId: id(n + 100), lessonTitle, order: n },
  state: 'practicing',
  mastery: null,
  evidenceCount: 0,
  recent: { correct: 0, total: 0 },
  retrievability: null,
  ...over,
});
const concepts = [
  concept(11, 'for loops', 'Counting with for', { mastery: 0.42, evidenceCount: 4, recent: { correct: 1, total: 4 } }),
  concept(12, 'list indexing', 'Lists and positions', { mastery: 0.55, evidenceCount: 5, recent: { correct: 2, total: 5 } }),
  concept(13, 'while loops', 'Looping with while', { state: 'unseen' }),
];
const edges = [{ from: id(11), to: id(13) }];
const upcoming = { lessonId: id(113), title: 'Looping with while', moduleTitle: 'Repeating work', minutes: 15, inProgress: false, startsModule: false };

function ranked(over: Partial<NextActionInput>): NextMovesView['actions'] {
  return rankNextActions({
    now,
    path: { id: PATH, goalAligned: true, targetDate: null, remainingMinutes: 140 },
    sessionMinutes: 25,
    upcoming,
    cards: { due: 0 },
    finishedModules: [],
    recent: { reviews: 0, lessonsCompleted: 1 },
    gaps: [],
    concepts,
    ...over,
  });
}

const path = { id: PATH, title: 'Python for data work' };
const views: Record<string, NextMovesView> = {
  gap: {
    path,
    actions: ranked({
      gaps: detectGaps({ concepts, edges, upcoming: { lessonId: upcoming.lessonId, title: upcoming.title, conceptIds: [id(13)] } }),
      cards: { due: 6 },
      finishedModules: [{ id: id(5), title: 'Python basics', justFinished: true, test: { attempts: 1, bestScore: 0.5, available: true } }],
    }),
    gaps: [],
    complete: false,
  },
  lesson: { path, actions: ranked({ upcoming: { ...upcoming, inProgress: true } }), gaps: [], complete: false },
  review: { path, actions: ranked({ cards: { due: 28 } }), gaps: [], complete: false },
  complete: { path, actions: [], gaps: [], complete: true },
};

export default async function NextMovesDesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const view = views[(await searchParams).view ?? 'gap'] ?? views.gap!;
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="mb-6 text-3xl font-semibold">{path.title}</h1>
      <NextMoves view={view} />
    </main>
  );
}
