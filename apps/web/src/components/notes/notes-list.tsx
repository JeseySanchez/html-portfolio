import { Button, EmptyState, Field, Input, Select } from '@lumen/ui';
import { Bookmark } from 'lucide-react';
import Link from 'next/link';
import type { NotesListView } from '@/lib/notes-types';
import { formatShortDate } from '@/lib/time';
import { NoteCard, RemoveBookmark } from './notes-controls';

/** The notes page body: bookmarks, a search and path filter, and every note newest first. */
export function NotesList({ view }: { view: NotesListView }) {
  const { notes, bookmarks, paths, filter, nextCursor } = view;
  const filtered = Boolean(filter.query || filter.pathId);
  const moreHref = nextCursor ? `/notes?${new URLSearchParams({ ...(filter.query ? { q: filter.query } : {}), ...(filter.pathId ? { path: filter.pathId } : {}), after: nextCursor })}` : null;

  return (
    <>
      {bookmarks && bookmarks.length > 0 && (
        <section aria-labelledby="bookmarks-heading" className="mt-8">
          <h2 id="bookmarks-heading" className="text-lg font-semibold">
            Bookmarks
          </h2>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {bookmarks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-4 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <Bookmark aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <Link href={`/lessons/${b.lesson_id}${b.section_id ? `#${b.section_id}` : ''}`} className="font-medium underline-offset-4 hover:underline">
                      {b.lesson_title}
                    </Link>
                    <p className="text-sm text-ink-muted">
                      {b.path_title}
                      {b.section_title ? `, at ${b.section_title}` : ''}. Saved {formatShortDate(b.updated_at)}.
                    </p>
                  </div>
                </div>
                <RemoveBookmark lessonId={b.lesson_id} title={b.lesson_title} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="all-notes" className="mt-10">
        <h2 id="all-notes" className="text-lg font-semibold">
          {filter.paged ? 'Older notes' : 'All notes'}
        </h2>
        {(paths.length > 0 || filtered) && (
          <form method="get" action="/notes" role="search" className="mt-3 flex flex-wrap items-end gap-3">
            <Field label="Search your notes" className="min-w-[14rem] flex-1">
              <Input type="search" name="q" defaultValue={filter.query} maxLength={100} placeholder="A word or phrase" />
            </Field>
            {paths.length > 1 && (
              <Field label="Path" className="w-full sm:w-64">
                <Select name="path" defaultValue={filter.pathId ?? ''}>
                  <option value="">All paths</option>
                  {paths.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Button type="submit" variant="secondary">
              Search
            </Button>
            {filtered && (
              <Button asChild variant="ghost">
                <Link href="/notes">Clear</Link>
              </Button>
            )}
          </form>
        )}

        {notes.length === 0 ? (
          filtered ? (
            <p className="mt-6 text-ink-muted">No notes match. Try a shorter word, or clear the search.</p>
          ) : (
            <EmptyState
              className="mt-6"
              title="No notes yet"
              action={
                <Button asChild variant="secondary">
                  <Link href="/paths">Go to your paths</Link>
                </Button>
              }
            >
              Open a lesson and choose Add note. Select a sentence first to quote it in your note.
            </EmptyState>
          )
        ) : (
          <>
            {filtered && (
              <p className="mt-4 text-sm text-ink-muted" aria-live="polite">
                {notes.length}
                {nextCursor ? '+' : ''} {notes.length === 1 ? 'note' : 'notes'} found.
              </p>
            )}
            <ul className="mt-4 space-y-3">
              {notes.map((n) => (
                <li key={n.id}>
                  <NoteCard note={n} context={{ lessonId: n.lesson_id, lessonTitle: n.lesson_title, pathTitle: n.path_title }} />
                </li>
              ))}
            </ul>
          </>
        )}
        {moreHref && (
          <div className="mt-6">
            <Button asChild variant="secondary">
              <Link href={moreHref}>Show older notes</Link>
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
