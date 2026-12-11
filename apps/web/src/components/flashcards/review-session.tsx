'use client';
import { Button, cn, EmptyState, Notice } from '@lumen/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { reviewCardAction, type ReviewResult } from '@/actions/flashcards';
import type { ReviewCardView, ReviewSessionView } from '@/lib/flashcard-types';
import { formatDueIn } from '@/lib/time';
import { PassageNote } from '@/components/research/passage-note';
import { CardText, ClozeExtra } from './card-face';

type Rating = 1 | 2 | 3 | 4;
const RATINGS: { value: Rating; label: string; hint: string }[] = [
  { value: 1, label: 'Again', hint: 'I didn’t remember' },
  { value: 2, label: 'Hard', hint: 'I remembered with effort' },
  { value: 3, label: 'Good', hint: 'I remembered' },
  { value: 4, label: 'Easy', hint: 'I knew it at once' },
];

/**
 * A review session: one card at a time, the learner recalls the answer, reveals it and rates how
 * well they remembered. Space or Enter shows the answer; 1–4 rate it. Cards that come back within
 * minutes (learning steps) return at the end of the session. `preview` (design gallery only) rates
 * locally without saving.
 */
export function ReviewSession({ session, now, preview = false }: { session: ReviewSessionView; now: number; preview?: boolean }) {
  const router = useRouter();
  const [queue, setQueue] = useState<ReviewCardView[]>(session.cards);
  const [learning, setLearning] = useState<(ReviewCardView & { returnsAt: number })[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [shownAt, setShownAt] = useState(now);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string | null>(null);
  const [done, setDone] = useState({ reviewed: 0, again: 0 });
  const revealButton = useRef<HTMLButtonElement>(null);
  const answerHeading = useRef<HTMLParagraphElement>(null);

  const fromLearning = queue.length === 0 && learning.length > 0;
  const current: ReviewCardView | undefined = queue[0] ?? [...learning].sort((a, b) => a.returnsAt - b.returnsAt)[0];
  const remaining = queue.length + learning.length;

  const reveal = () => {
    setRevealed(true);
    requestAnimationFrame(() => answerHeading.current?.focus());
  };

  const rate = async (rating: Rating) => {
    if (!current || pending || !revealed) return;
    setPending(true);
    setError(null);
    const result: ReviewResult = preview
      ? { ok: true, requeue: null, dueAt: new Date() }
      : await reviewCardAction({ cardId: current.id, rating, version: current.version, durationMs: Math.min(3_600_000, Math.max(0, Date.now() - shownAt)) });
    setPending(false);
    if (!result.ok && !result.skip) {
      setError(result.message);
      return;
    }
    setSkipped(result.ok ? null : result.message);
    if (fromLearning) setLearning((l) => l.filter((c) => c.id !== current.id));
    else setQueue((q) => q.slice(1));
    if (result.ok) {
      setDone((d) => ({ reviewed: d.reviewed + 1, again: d.again + (rating === 1 ? 1 : 0) }));
      const requeue = result.requeue;
      if (requeue) setLearning((l) => [...l.filter((c) => c.id !== requeue.id), { ...requeue, lessonTitle: current.lessonTitle, notebookTitle: current.notebookTitle, returnsAt: new Date(result.dueAt).getTime() }]);
    }
    setRevealed(false);
    setShownAt(Date.now());
    requestAnimationFrame(() => revealButton.current?.focus());
  };

  // Keyboard: Space/Enter reveals, 1–4 rate (not while typing or with modifier keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]') || (target.tagName === 'BUTTON' && !revealed && (e.key === ' ' || e.key === 'Enter')))) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        reveal();
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void rate(Number(e.key) as Rating);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (session.cards.length === 0) {
    return (
      <EmptyState
        title="Nothing to review right now"
        action={
          <Button asChild variant="secondary">
            <Link href="/flashcards">Back to flashcards</Link>
          </Button>
        }
      >
        {session.totalCards === 0
          ? 'You have no flashcards here yet. Open a lesson and make cards from it, or write your own.'
          : session.nextDue
            ? `Your next card is due ${formatDueIn(session.nextDue, now)}.${session.newAllowance === 0 ? ' You’ve also started today’s 20 new cards.' : ''}`
            : 'You’ve started today’s 20 new cards. More will be ready tomorrow.'}
      </EmptyState>
    );
  }

  if (!current) {
    const more = session.remaining.due + session.remaining.newCards > session.cards.length;
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">Session complete</h2>
        <p className="mt-2 text-ink-muted">
          You reviewed {done.reviewed} {done.reviewed === 1 ? 'card' : 'cards'}
          {done.again > 0 ? `, and ${done.again} will come back soon so you can try again` : ''}.
        </p>
        {preview && <p className="mt-2 text-sm text-ink-muted">Preview: ratings weren’t saved.</p>}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {more && !preview && <Button onClick={() => router.refresh()}>Keep going</Button>}
          <Button asChild variant={more ? 'secondary' : 'primary'}>
            <Link href="/flashcards">Back to flashcards</Link>
          </Button>
        </div>
      </div>
    );
  }

  const progress = done.reviewed / (done.reviewed + remaining);
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-sm text-ink-muted">
        <div
          role="progressbar"
          aria-label="Session progress"
          aria-valuemin={0}
          aria-valuemax={done.reviewed + remaining}
          aria-valuenow={done.reviewed}
          className="h-1 flex-1 overflow-hidden rounded-full bg-sunken"
        >
          <div className="h-full bg-accent transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <span>
          {remaining} {remaining === 1 ? 'card' : 'cards'} left
        </span>
      </div>

      <article aria-labelledby="card-front" className="rounded-panel border border-line bg-surface shadow-[0_1px_0_var(--lm-line)]">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-2.5 text-sm text-ink-muted">
          <span>
            {current.state === 'new' ? 'New card' : current.state === 'review' ? 'Review' : 'Learning'}
            {current.lessonTitle ? (
              <>
                {' from '}
                <Link href={`/lessons/${current.lessonId}`} className="underline-offset-4 hover:text-ink hover:underline">
                  {current.lessonTitle}
                </Link>
              </>
            ) : current.notebookTitle ? (
              <>
                {' from '}
                <Link href={`/notebooks/${current.notebookId}/practice`} className="underline-offset-4 hover:text-ink hover:underline">
                  {current.notebookTitle}
                </Link>
              </>
            ) : null}
          </span>
          {fromLearning && <span>Back for another try</span>}
        </header>

        <div className="px-5 py-8 sm:px-8 sm:py-10">
          <h2 id="card-front" className="sr-only">
            Question
          </h2>
          <CardText type={current.type} front={current.front} back={current.back} side="front" className="text-lg sm:text-xl" />

          {revealed && (
            <div className="mt-6 border-t border-dashed border-line-strong pt-6">
              <p ref={answerHeading} tabIndex={-1} className="mb-2 text-sm font-medium text-ink-subtle outline-none">
                Answer
              </p>
              <CardText type={current.type} front={current.front} back={current.back} side="back" className="text-lg sm:text-xl" />
              {current.type === 'cloze' && <ClozeExtra back={current.back} />}
              {current.passage && <PassageNote passage={current.passage} className="mt-6 rounded-panel bg-sunken px-4 py-3 text-sm" />}
            </div>
          )}
        </div>
      </article>

      <div className="mt-5">
        {!revealed ? (
          <Button ref={revealButton} className="w-full" size="lg" onClick={reveal} autoFocus>
            Show answer
            <kbd className="ml-2 hidden rounded border border-current/30 px-1.5 text-xs font-normal opacity-80 sm:inline">Space</kbd>
          </Button>
        ) : (
          <div role="group" aria-label="How well did you remember it?" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {RATINGS.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => void rate(r.value)}
                disabled={pending}
                title={r.hint}
                className={cn(
                  'flex flex-col items-center rounded-control border px-3 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60',
                  r.value === 1 ? 'border-line-strong bg-surface hover:border-danger hover:text-danger' : r.value === 3 ? 'border-accent bg-accent text-accent-ink hover:opacity-90' : 'border-line-strong bg-surface hover:border-ink-subtle',
                )}
              >
                <span className="font-medium">
                  {r.label}
                  <span className="sr-only">: {r.hint}, next review in</span>
                </span>
                <span className={cn('text-sm', r.value === 3 ? 'opacity-90' : 'text-ink-muted')}>{current.intervals[r.value]}</span>
                <kbd className="sr-only">Key {r.value}</kbd>
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 text-center text-sm text-ink-muted">{revealed ? 'Rate how well you remembered it. Keys 1 to 4 work too.' : 'Recall the answer, then show it.'}</p>
      </div>

      {error && (
        <Notice tone="error" className="mt-4">
          {error}
        </Notice>
      )}
      {skipped && (
        <Notice className="mt-4">
          {skipped} It was skipped.
        </Notice>
      )}
      {preview && <p className="mt-4 text-center text-sm text-ink-muted">Preview: ratings aren’t saved.</p>}
      <p aria-live="polite" className="sr-only">
        {done.reviewed > 0 ? `${done.reviewed} reviewed, ${remaining} left` : ''}
      </p>
    </div>
  );
}
