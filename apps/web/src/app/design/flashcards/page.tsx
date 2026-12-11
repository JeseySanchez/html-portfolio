import 'katex/dist/katex.min.css';
import type { CardView, DecksView, LessonCardsView, ReviewSessionView } from '@lumen/core';
import { notFound } from 'next/navigation';
import { DecksOverview, DeckCards } from '@/components/flashcards/decks';
import { LessonFlashcards } from '@/components/flashcards/lesson-flashcards';
import { ReviewSession } from '@/components/flashcards/review-session';

export const metadata = { title: 'Flashcards' };

// Fixed data for the flashcard screens. ?view=lesson | decks | deck | review | review-source | empty.
// The review session runs in preview mode here: ratings advance locally and aren't saved.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = new Date('2026-12-17T09:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
const PATH = id(2);
const LESSON = id(4);

const cards: CardView[] = [
  { id: id(41), lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, type: 'basic', front: 'What does the **median** ignore that the mean does not?', back: 'How far the extreme values are; only their order matters.', origin: 'ai', suspended: false, state: 'review', dueAt: at(-2), reps: 3, lapses: 0, createdAt: at(-200) },
  { id: id(42), lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, type: 'cloze', front: 'For $n$ values the {{mean}} is $\\bar{x} = \\frac{1}{n}\\sum x_i$.', back: 'Add every value and divide by how many there are.', origin: 'ai', suspended: false, state: 'learning', dueAt: at(0.1), reps: 1, lapses: 0, createdAt: at(-30) },
  { id: id(43), lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, type: 'basic', front: 'Median of 1, 3, 4, 7, 9?', back: '4', origin: 'manual', suspended: false, state: 'new', dueAt: at(0), reps: 0, lapses: 0, createdAt: at(-1) },
  { id: id(44), lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, type: 'basic', front: 'Is the mean robust to outliers?', back: 'No. One extreme value pulls it towards itself.', origin: 'ai', suspended: true, state: 'review', dueAt: at(90), reps: 5, lapses: 1, createdAt: at(-400) },
];

const lessonView: LessonCardsView = {
  lessonId: LESSON,
  pathId: PATH,
  cards,
  job: null,
  hasMaterial: true,
  canGenerate: true,
  canAdd: true,
  aiAvailable: true,
};

const decks: DecksView = {
  decks: [
    { pathId: PATH, pathTitle: 'Statistics for everyday decisions', total: 46, due: 12, newCards: 8, suspended: 2, nextDue: at(-2) },
    { pathId: id(3), pathTitle: 'Spanish for travel', total: 30, due: 0, newCards: 0, suspended: 0, nextDue: at(20) },
  ],
  notebookDecks: [{ notebookId: id(200), notebookTitle: 'Statistics reading', total: 20, due: 3, newCards: 12, suspended: 0, nextDue: at(-1) }],
  totals: { cards: 96, due: 15, newAvailable: 14 },
  newAllowance: 14,
  reviewedToday: 6,
};

const intervals = (again: string, hard: string, good: string, easy: string) => ({ 1: again, 2: hard, 3: good, 4: easy });
const session: ReviewSessionView = {
  path: { id: PATH, title: 'Statistics for everyday decisions' },
  cards: [
    { id: id(41), version: 3, type: 'basic', front: cards[0]!.front, back: cards[0]!.back, lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, notebookId: null, notebookTitle: null, passage: null, state: 'review', dueAt: at(-2), intervals: intervals('10 min', '4 days', '11 days', '1.1 mo') },
    { id: id(42), version: 1, type: 'cloze', front: cards[1]!.front, back: cards[1]!.back, lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, notebookId: null, notebookTitle: null, passage: null, state: 'learning', dueAt: at(0), intervals: intervals('1 min', '6 min', '1 day', '3 days') },
    { id: id(43), version: 0, type: 'basic', front: cards[2]!.front, back: cards[2]!.back, lessonId: LESSON, lessonTitle: 'Mean and median', pathId: PATH, notebookId: null, notebookTitle: null, passage: null, state: 'new', dueAt: at(0), intervals: intervals('1 min', '6 min', '10 min', '8 days') },
  ],
  notebook: null,
  remaining: { due: 2, newCards: 1 },
  totalCards: 46,
  nextDue: at(3),
  newAllowance: 14,
};

const sourceSession: ReviewSessionView = {
  ...session,
  path: null,
  notebook: { id: id(200), title: 'Statistics reading' },
  cards: [
    {
      id: id(51),
      version: 1,
      type: 'basic',
      front: 'Why should a report on house prices use the median rather than the mean?',
      back: 'A few very expensive homes pull the mean up; the median stays at the price of a typical home.',
      lessonId: null,
      lessonTitle: null,
      pathId: null,
      notebookId: id(200),
      notebookTitle: 'Statistics reading',
      passage: { sourceId: id(201), sourceTitle: 'Field guide to statistics.pdf', pageStart: 6, pageEnd: 6, at: 3105, len: 67, quote: 'For skewed data such as incomes or house prices, report the median.' },
      state: 'review',
      dueAt: at(-1),
      intervals: intervals('10 min', '3 days', '9 days', '24 days'),
    },
  ],
  remaining: { due: 1, newCards: 0 },
  totalCards: 20,
};

export default async function FlashcardsDesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const view = (await searchParams).view ?? 'lesson';
  const t = now.getTime();
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      {view === 'lesson' && <LessonFlashcards view={lessonView} canGenerate now={t} />}
      {view === 'decks' && (
        <>
          <h1 className="mb-6 text-3xl font-semibold">Flashcards</h1>
          <DecksOverview view={decks} now={t} />
        </>
      )}
      {view === 'empty' && (
        <>
          <h1 className="mb-6 text-3xl font-semibold">Flashcards</h1>
          <DecksOverview view={{ decks: [], notebookDecks: [], totals: { cards: 0, due: 0, newAvailable: 0 }, newAllowance: 20, reviewedToday: 0 }} now={t} />
          <div className="mt-10">
            <ReviewSession session={{ ...session, cards: [], remaining: { due: 0, newCards: 0 } }} now={t} preview />
          </div>
        </>
      )}
      {view === 'deck' && (
        <>
          <h1 className="mb-6 text-3xl font-semibold">Statistics for everyday decisions</h1>
          <DeckCards view={{ path: { id: PATH, title: 'Statistics for everyday decisions' }, cards, counts: { total: 4, due: 1, newCards: 1, suspended: 1 } }} now={t} />
        </>
      )}
      {view === 'review' && (
        <>
          <h1 className="sr-only">Review flashcards</h1>
          <ReviewSession session={session} now={t} preview />
        </>
      )}
      {view === 'review-source' && (
        <>
          <h1 className="sr-only">Review flashcards</h1>
          <ReviewSession session={sourceSession} now={t} preview />
        </>
      )}
    </main>
  );
}
