import 'katex/dist/katex.min.css';
import type { LessonNotesView, NotesListView } from '@lumen/core';
import { notFound } from 'next/navigation';
import { AddNoteButton, BookmarkButton, LessonNotes } from '@/components/notes/notes-controls';
import { NotesList } from '@/components/notes/notes-list';
import { LessonMarkdown } from '@/lib/markdown/lesson-markdown';

export const metadata = { title: 'Notes' };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = new Date('2026-12-08T09:30:00Z');
const later = new Date('2026-12-09T16:00:00Z');

const notes: LessonNotesView['notes'] = [
  { id: id(21), lesson_id: id(4), path_id: id(2), body: 'The median ignores **how far** the extreme values are, only their order.', quote: 'The median is the middle value once the values are sorted.', section_id: 's-the-median', section_title: 'The median', created_at: at, updated_at: at },
  { id: id(22), lesson_id: id(4), path_id: id(2), body: 'For $n$ values the mean is $\\bar{x} = \\frac{1}{n}\\sum x_i$.\n\n- check with the example\n- try it on my own data', quote: null, section_id: null, section_title: null, created_at: at, updated_at: later },
];

const list: NotesListView = {
  notes: notes.map((n) => ({ ...n, lesson_title: 'Mean and median', path_title: 'Statistics for everyday decisions' })),
  nextCursor: 'design',
  bookmarks: [{ id: id(31), lesson_id: id(4), path_id: id(2), section_id: 's-the-median', section_title: 'The median', updated_at: later, lesson_title: 'Mean and median', path_title: 'Statistics for everyday decisions' }],
  paths: [
    { id: id(2), title: 'Statistics for everyday decisions' },
    { id: id(3), title: 'Spanish for travel' },
  ],
  filter: { query: '', pathId: null, paged: false },
};

const LESSON = `## The mean

Add every value and divide by how many there are.

## The median

The median is the middle value once the values are sorted. When one value is far from the others, the mean moves towards it and the median does not.

## Example

Sort $3, 9, 4, 1, 7$ to get $1, 3, 4, 7, 9$: the median is $4$.

## Example

With an even count, the median is halfway between the two middle values.`;

/**
 * Notes and bookmarks on a short lesson (?view=lesson, the default) and the notes page
 * (?view=list), for visual, accessibility and interaction review. Not served in production; saving
 * calls the real server actions, which refuse a signed-out visitor.
 */
export default async function NotesDesignPage({ searchParams }: { searchParams: Promise<{ view?: string; empty?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const { view, empty } = await searchParams;
  if (view === 'list') {
    const shown: NotesListView = empty ? { ...list, notes: [], bookmarks: [], paths: [], nextCursor: null } : list;
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-semibold">Notes</h1>
        <NotesList view={shown} />
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold">Mean and median</h1>
      <div className="mt-6 flex flex-wrap items-center gap-2 border-y border-line py-2">
        <AddNoteButton articleId="lesson-body" />
        <BookmarkButton lessonId={id(4)} articleId="lesson-body" bookmark={empty ? null : { id: id(31), lesson_id: id(4), section_id: 's-the-median', section_title: 'The median', updated_at: later }} />
      </div>
      <article id="lesson-body" className="lm-lesson mt-8">
        <LessonMarkdown markdown={LESSON} />
      </article>
      <footer className="mt-14 border-t border-line pt-8">
        <LessonNotes lessonId={id(4)} notes={empty ? [] : notes} />
      </footer>
    </main>
  );
}
