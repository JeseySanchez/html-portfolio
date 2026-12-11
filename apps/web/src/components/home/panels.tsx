import { Button } from '@lumen/ui';
import Link from 'next/link';
import type { HomeView } from '@/lib/home-types';
import { plural } from '@/lib/paths';
import { formatDueIn } from '@/lib/time';

/** The lesson the learner was partway through (shown when it isn't already the next move). */
export function ResumeLesson({ resume }: { resume: NonNullable<HomeView['resume']> }) {
  return (
    <section aria-labelledby="resume" className="flex flex-wrap items-center justify-between gap-4 rounded-panel border border-line bg-surface p-5">
      <div className="min-w-0">
        <h2 id="resume" className="text-sm font-medium text-ink-muted">
          Pick up where you left off
        </h2>
        <p className="mt-1 font-semibold">{resume.lessonTitle}</p>
        <p className="mt-0.5 text-sm text-ink-muted">
          {resume.pathTitle}. {resume.percent}% read, about {resume.minutesLeft} min left.
        </p>
      </div>
      <Button asChild variant="secondary">
        <Link href={`/lessons/${resume.lessonId}`}>Continue reading</Link>
      </Button>
    </section>
  );
}

/** Flashcards due across the learner's active paths. */
export function ReviewsPanel({ reviews, now }: { reviews: HomeView['reviews']; now: number }) {
  return (
    <section aria-labelledby="reviews" className="rounded-panel border border-line bg-surface p-5 sm:p-6">
      <h2 id="reviews" className="text-sm font-medium text-ink-muted">
        Flashcards
      </h2>
      {reviews.total === 0 ? (
        <>
          <p className="mt-2 font-semibold">No cards yet</p>
          <p className="mt-1 text-sm text-ink-muted">Make cards from any lesson, and they come back here when it’s time to review them.</p>
        </>
      ) : (
        <>
          <p className="mt-2">
            <span className="text-3xl font-semibold tracking-[-0.02em]">{reviews.due}</span>
            <span className="text-ink-muted"> {reviews.due === 1 ? 'card' : 'cards'} due</span>
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {reviews.due === 0 && reviews.nextDue ? `The next one is due ${formatDueIn(reviews.nextDue, now)}. ` : ''}
            {reviews.newCards > 0 ? `${plural(reviews.newCards, 'new card')} to learn.` : ''}
          </p>
          {(reviews.due > 0 || reviews.newCards > 0) && (
            <Button asChild variant={reviews.due > 0 ? 'primary' : 'secondary'} className="mt-4">
              <Link href="/flashcards/review">{reviews.due > 0 ? 'Review now' : 'Learn new cards'}</Link>
            </Button>
          )}
          <Link href="/flashcards" className="mt-3 block text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
            All decks
          </Link>
        </>
      )}
    </section>
  );
}

/** The paths the learner is following, with how far they are. */
export function PathsList({ paths }: { paths: HomeView['paths'] }) {
  return (
    <section aria-labelledby="paths">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="paths" className="text-lg font-semibold">
          Your paths
        </h2>
        <Link href="/paths" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          All paths
        </Link>
      </div>
      <ul className="mt-3 divide-y divide-line rounded-panel border border-line bg-surface">
        {paths.map((p) => (
          <li key={p.id} className="p-4 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Link href={`/paths/${p.id}`} className="font-medium underline-offset-4 outline-focus hover:underline">
                {p.title}
              </Link>
              <span className="text-sm text-ink-muted">
                {p.completed} of {plural(p.total, 'lesson')} read
                {p.due > 0 ? `, ${plural(p.due, 'card')} due` : ''}
              </span>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-accent-soft"
              role="progressbar"
              aria-label={`Lessons read in ${p.title}`}
              aria-valuemin={0}
              aria-valuemax={p.total}
              aria-valuenow={p.completed}
            >
              <div className="h-full rounded-full bg-accent" style={{ width: `${(p.completed / Math.max(1, p.total)) * 100}%` }} />
            </div>
            <p className="mt-2 text-sm text-ink-muted">
              {p.nextLesson ? (
                <>
                  Next:{' '}
                  <Link href={`/lessons/${p.nextLesson.id}`} className="text-ink underline-offset-4 hover:underline">
                    {p.nextLesson.title}
                  </Link>
                </>
              ) : (
                'Every lesson read.'
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
