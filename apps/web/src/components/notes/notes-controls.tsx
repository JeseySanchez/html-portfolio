'use client';
import { Button, Field, Notice, Textarea, cn } from '@lumen/ui';
import { Bookmark, BookmarkCheck, NotebookPen } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { bookmarkAction, createNoteAction, deleteNoteAction, updateNoteAction } from '@/actions/notes';
import { ChatMarkdown } from '@/lib/markdown/chat-markdown';
import { ADD_NOTE_EVENT, lessonSelection, sectionInView, type AddNoteDetail, type SectionRef } from '@/lib/lesson-sections';
import type { LessonNotesView } from '@/lib/notes-types';
import type { ActionState } from '@/lib/action-state-types';
import { formatShortDate } from '@/lib/time';
import { useFormAction } from '@/lib/use-form-action';

type NoteRow = LessonNotesView['notes'][number];
type BookmarkRow = NonNullable<LessonNotesView['bookmark']>;

const NOTE_MAX = 20_000;

// ---------------------------------------------------------------------------
// Toolbar: bookmark and add note
// ---------------------------------------------------------------------------

/** Bookmarks the lesson at the section being read, or removes the bookmark. */
export function BookmarkButton({ lessonId, articleId, bookmark }: { lessonId: string; articleId: string; bookmark: BookmarkRow | null }) {
  const [state, onSubmit, pending] = useFormAction(bookmarkAction.bind(null, lessonId), { status: 'idle' });
  const [section, setSection] = useState<SectionRef | null>(null);
  const on = Boolean(bookmark);
  return (
    <form onSubmit={onSubmit} className="flex items-center gap-2">
      <input type="hidden" name="intent" value={on ? 'remove' : 'add'} />
      <input type="hidden" name="sectionId" value={section?.sectionId ?? ''} />
      <input type="hidden" name="sectionTitle" value={section?.sectionTitle ?? ''} />
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        pending={pending}
        aria-pressed={on}
        // Read the section before the form data is collected.
        onPointerDown={() => setSection(sectionInView(articleId))}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setSection(sectionInView(articleId))}
        onFocus={() => setSection(sectionInView(articleId))}
        title={on ? 'Remove the bookmark' : 'Bookmark this lesson at the section you’re reading'}
      >
        {on ? <BookmarkCheck aria-hidden className="size-4 text-accent" /> : <Bookmark aria-hidden className="size-4" />}
        {on ? 'Bookmarked' : 'Bookmark'}
      </Button>
      {on && bookmark?.section_id && (
        <a href={`#${bookmark.section_id}`} className="max-w-[16ch] truncate text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline" title={bookmark.section_title ?? undefined}>
          <span className="sr-only">Go to bookmarked section: </span>
          {bookmark.section_title}
        </a>
      )}
      {state.status === 'error' && (
        <span role="alert" className="text-sm text-danger">
          {state.message}
        </span>
      )}
    </form>
  );
}

/** Opens the notes composer below the lesson, quoting the selected text if there is any. */
export function AddNoteButton({ articleId }: { articleId: string }) {
  const captured = useRef<ReturnType<typeof lessonSelection>>(null);
  const open = () => {
    const sel = lessonSelection(articleId) ?? captured.current;
    captured.current = null;
    const detail: AddNoteDetail = { quote: sel?.quote ?? null, section: sel?.section ?? sectionInView(articleId) };
    window.dispatchEvent(new CustomEvent<AddNoteDetail>(ADD_NOTE_EVENT, { detail }));
  };
  return (
    <Button type="button" variant="ghost" size="sm" onPointerDown={() => (captured.current = lessonSelection(articleId))} onClick={open} title="Select text in the lesson first to quote it">
      <NotebookPen aria-hidden className="size-4" />
      Add note
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Notes under the lesson
// ---------------------------------------------------------------------------

function Composer({ lessonId, draft, onDone }: { lessonId: string; draft: AddNoteDetail; onDone: () => void }) {
  const [state, onSubmit, pending] = useFormAction<ActionState>(async (prev, form) => {
    const result = await createNoteAction(lessonId, prev, form);
    if (result.status === 'success') onDone();
    return result;
  }, { status: 'idle' });
  const [body, setBody] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, [draft]);

  const error = state.status === 'error' ? (state.fieldErrors?.body?.[0] ?? null) : null;
  return (
    <form onSubmit={onSubmit} aria-label="New note" className="space-y-3 rounded-panel border border-line bg-surface p-4">
      {draft.quote && (
        <blockquote className="border-l-2 border-mark pl-3 text-sm text-ink-muted">
          <span className="sr-only">Quoting: </span>
          {draft.quote}
        </blockquote>
      )}
      <input type="hidden" name="quote" value={draft.quote ?? ''} />
      <input type="hidden" name="sectionId" value={draft.section?.sectionId ?? ''} />
      <input type="hidden" name="sectionTitle" value={draft.section?.sectionTitle ?? ''} />
      <Field label="Your note" hint={draft.section ? `Under “${draft.section.sectionTitle}”. Markdown and $math$ work.` : 'Markdown and $math$ work.'} error={error ?? undefined}>
        <Textarea
          ref={ref}
          name="body"
          rows={4}
          value={body}
          maxLength={NOTE_MAX}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            if (e.key === 'Escape' && !body.trim()) onDone();
          }}
        />
      </Field>
      {state.status === 'error' && !error && <Notice tone="error">{state.message}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" pending={pending} disabled={!body.trim()}>
          Save note
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** "Your notes" under a lesson: the learner's notes in order, and a composer. */
export function LessonNotes({ lessonId, notes }: { lessonId: string; notes: NoteRow[] }) {
  const [draft, setDraft] = useState<AddNoteDetail | null>(null);
  const [announce, setAnnounce] = useState('');
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    const onAdd = (e: Event) => {
      setDraft({ ...(e as CustomEvent<AddNoteDetail>).detail });
      section.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    window.addEventListener(ADD_NOTE_EVENT, onAdd);
    return () => window.removeEventListener(ADD_NOTE_EVENT, onAdd);
  }, []);

  return (
    <section ref={section} id="notes" aria-labelledby="notes-heading" className="mb-10 scroll-mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="notes-heading" className="text-lg font-semibold">
          Your notes
        </h2>
        <Link href="/notes" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          All notes
        </Link>
      </div>
      {notes.length === 0 && !draft && <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">Write down what you want to remember. Select text in the lesson first to quote it.</p>}
      {notes.length > 0 && (
        <ul className="mt-4 space-y-3">
          {notes.map((n) => (
            <li key={n.id}>
              <NoteCard note={n} onDeleted={() => setAnnounce('Note deleted')} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        {draft ? (
          <Composer
            lessonId={lessonId}
            draft={draft}
            onDone={() => {
              setDraft(null);
            }}
          />
        ) : (
          <Button type="button" variant="secondary" size="sm" onClick={() => setDraft({ quote: null, section: null })}>
            <NotebookPen aria-hidden className="size-4" />
            Add a note
          </Button>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// One note: read, edit, delete
// ---------------------------------------------------------------------------

export type NoteContext = { lessonId: string; lessonTitle: string; pathTitle: string };

export function NoteCard({ note, context, onDeleted }: { note: NoteRow; context?: NoteContext; onDeleted?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const [saveState, onSave, saving] = useFormAction<ActionState>(async (prev, form) => {
    const result = await updateNoteAction(note.id, prev, form);
    if (result.status === 'success') {
      setEditing(false);
      requestAnimationFrame(() => editButton.current?.focus());
    }
    return result;
  }, { status: 'idle' });
  const [deleteState, onDelete, deleting] = useFormAction<ActionState>(async (prev, form) => {
    const result = await deleteNoteAction(note.id, prev, form);
    if (result.status === 'success') onDeleted?.();
    return result;
  }, { status: 'idle' });
  const [body, setBody] = useState(note.body);
  const headingId = useId();

  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing]);

  const lessonHref = context ? `/lessons/${context.lessonId}${note.section_id ? `#${note.section_id}` : ''}` : note.section_id ? `#${note.section_id}` : null;
  const edited = new Date(note.updated_at).getTime() - new Date(note.created_at).getTime() > 1000;
  const error = saveState.status === 'error' ? saveState.message : deleteState.status === 'error' ? deleteState.message : null;

  return (
    <article aria-labelledby={headingId} className={cn('rounded-panel border border-line bg-surface p-4', deleting && 'opacity-60')}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-ink-muted">
        <h3 id={headingId} className="min-w-0 font-normal">
          {context ? (
            <>
              <Link href={lessonHref!} className="font-medium text-ink underline-offset-4 hover:underline">
                {context.lessonTitle}
              </Link>
              <span>
                {' '}
                in {context.pathTitle}
                {note.section_title ? `, ${note.section_title}` : ''}
              </span>
            </>
          ) : note.section_title && lessonHref ? (
            <a href={lessonHref} className="underline-offset-4 hover:text-ink hover:underline">
              {note.section_title}
            </a>
          ) : (
            <span>Note</span>
          )}
        </h3>
        <span>
          {formatShortDate(note.created_at)}
          {edited ? ', edited' : ''}
        </span>
      </header>

      {note.quote && <blockquote className="mt-3 border-l-2 border-mark pl-3 text-sm text-ink-muted">{note.quote}</blockquote>}

      {editing ? (
        <form onSubmit={onSave} className="mt-3 space-y-3" aria-label="Edit note">
          <Field label="Note" hideLabel error={saveState.status === 'error' ? saveState.fieldErrors?.body : undefined}>
            <Textarea
              ref={editRef}
              name="body"
              rows={Math.min(12, Math.max(3, body.split('\n').length + 1))}
              value={body}
              maxLength={NOTE_MAX}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
                if (e.key === 'Escape') {
                  setBody(note.body);
                  setEditing(false);
                }
              }}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" size="sm" pending={saving} disabled={!body.trim()}>
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setBody(note.body);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="lm-lesson lm-chat mt-3 [overflow-wrap:anywhere]">
          <ChatMarkdown markdown={note.body} streaming={false} />
        </div>
      )}

      {!editing && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirming ? (
            <form onSubmit={onDelete} className="flex flex-wrap items-center gap-2">
              <span className="text-sm">Delete this note?</span>
              <Button type="submit" size="sm" variant="danger" pending={deleting}>
                Delete
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
            </form>
          ) : (
            <>
              <Button ref={editButton} type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </article>
  );
}

/** Removes a bookmark from the notes page. */
export function RemoveBookmark({ lessonId, title }: { lessonId: string; title: string }) {
  const [state, onSubmit, pending] = useFormAction(bookmarkAction.bind(null, lessonId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex items-center gap-2">
      <input type="hidden" name="intent" value="remove" />
      <Button type="submit" size="sm" variant="ghost" pending={pending} aria-label={`Remove bookmark: ${title}`}>
        Remove
      </Button>
      {state.status === 'error' && (
        <span role="alert" className="text-sm text-danger">
          {state.message}
        </span>
      )}
    </form>
  );
}
