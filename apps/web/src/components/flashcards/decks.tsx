import { Button, EmptyState } from '@lumen/ui';
import Link from 'next/link';
import type { DecksView, DeckView } from '@/lib/flashcard-types';
import { formatDueIn } from '@/lib/time';
import { CardItem } from './card-controls';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The flashcards page: what is due today, then one row per path. */
export function DecksOverview({ view, now }: { view: DecksView; now: number }) {
  const { decks, totals } = view;
  if (decks.length === 0) {
    return (
      <EmptyState
        title="No flashcards yet"
        action={
          <Button asChild variant="secondary">
            <Link href="/paths">Go to your paths</Link>
          </Button>
        }
      >
        Open a lesson and choose “Make cards from this lesson”, or write your own cards there. They’ll appear here, ready to review.
      </EmptyState>
    );
  }
  const ready = totals.due + totals.newAvailable;
  const soonest = decks
    .map((d) => d.nextDue)
    .filter((d): d is Date => d !== null && new Date(d).getTime() > now)
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];

  return (
    <div className="space-y-10">
      <section aria-labelledby="today" className="rounded-panel border border-line bg-surface p-5 sm:p-6">
        <h2 id="today" className="text-sm font-medium text-ink-muted">
          Today
        </h2>
        {ready > 0 ? (
          <>
            <p className="mt-1 text-2xl font-semibold tracking-tight">{plural(ready, 'card', 'cards')} to review</p>
            <p className="mt-1 text-ink-muted">
              {[totals.due > 0 && `${totals.due} due`, totals.newAvailable > 0 && `${totals.newAvailable} new`].filter(Boolean).join(' and ')}
              {view.reviewedToday > 0 ? `. You’ve done ${view.reviewedToday} in the last day.` : '.'}
            </p>
            <Button asChild className="mt-4">
              <Link href="/flashcards/review">Review all</Link>
            </Button>
          </>
        ) : (
          <>
            <p className="mt-1 text-2xl font-semibold tracking-tight">All caught up</p>
            <p className="mt-1 text-ink-muted">
              {soonest ? `Your next card is due ${formatDueIn(soonest, now)}.` : 'Nothing is due.'}
              {view.newAllowance === 0 ? ' You’ve started 20 new cards today, the daily limit.' : ''}
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="decks-heading">
        <h2 id="decks-heading" className="text-lg font-semibold">
          By path
        </h2>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {decks.map((d) => {
            const newHere = Math.min(d.newCards, view.newAllowance);
            return (
              <li key={d.pathId} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
                <div className="min-w-0 flex-1">
                  <Link href={`/flashcards/${d.pathId}`} className="font-medium underline-offset-4 hover:underline">
                    {d.pathTitle}
                  </Link>
                  <p className="text-sm text-ink-muted">
                    {plural(d.total, 'card', 'cards')}
                    {d.suspended > 0 ? `, ${d.suspended} suspended` : ''}
                  </p>
                </div>
                <dl className="flex gap-5 text-sm">
                  <div>
                    <dt className="text-ink-muted">Due</dt>
                    <dd className="font-medium tabular-nums">{d.due}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">New</dt>
                    <dd className="font-medium tabular-nums">{d.newCards}</dd>
                  </div>
                </dl>
                {d.due + newHere > 0 ? (
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`/flashcards/review?path=${d.pathId}`}>
                      Review<span className="sr-only"> {d.pathTitle}</span>
                    </Link>
                  </Button>
                ) : (
                  <span className="w-[4.75rem] text-sm text-ink-muted">Done</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** One path's cards, newest first, to browse and edit. */
export function DeckCards({ view, now }: { view: DeckView; now: number }) {
  if (view.cards.length === 0) {
    return (
      <EmptyState
        title="No cards in this path"
        action={
          <Button asChild variant="secondary">
            <Link href={`/paths/${view.path.id}`}>Open the path</Link>
          </Button>
        }
      >
        Open one of its lessons to make cards from it or write your own.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-3">
      {view.cards.map((c) => (
        <li key={c.id}>
          <CardItem card={c} now={now} showLesson />
        </li>
      ))}
    </ul>
  );
}
