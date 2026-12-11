import { Badge, Button, EmptyState, Notice } from '@lumen/ui';
import Link from 'next/link';
import { CardItem } from '@/components/flashcards/card-controls';
import { GenerationProgress } from '@/components/paths/generation-progress';
import type { PracticeJobView, PracticePanelView } from '@/lib/research-types';
import { PracticeMaker } from './practice-maker';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const percent = (n: number) => `${Math.round(n * 100)}%`;
const made = (d: Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** A set being written (live progress), or why the last one didn't finish. */
function JobState({ job, what, label }: { job: PracticeJobView | null; what: string; label: string }) {
  if (!job) return null;
  if (job.status === 'failed') return <Notice tone="error">{job.errorMessage ?? `The ${what} couldn’t be written. Try again.`}</Notice>;
  return <GenerationProgress jobId={job.id} initial={{ status: job.status, progress: job.progress, stage: job.stage, errorMessage: job.errorMessage, pathId: null }} onSuccess="refresh" label={label} compact />;
}

/** A notebook's cards and quizzes, and the form that makes more (also shown by the design gallery). */
export function PracticeBody({ view, now }: { view: PracticePanelView; now: number }) {
  const { cards, cardCounts, quizzes, jobs } = view;
  const unavailable = view.available ? null : 'Making cards and quizzes isn’t available right now.';
  const cardsWriting = jobs.cards !== null && jobs.cards.status !== 'failed';
  const quizWriting = jobs.quiz !== null && jobs.quiz.status !== 'failed';
  const blocked = {
    cards: unavailable ?? (cardsWriting ? 'Your cards are being written.' : !view.canMakeCards ? `This notebook has ${view.limits.maxCardSets} sets of cards, the most it keeps.` : null),
    quiz: unavailable ?? (quizWriting ? 'Your quiz is being written.' : !view.canMakeQuiz ? `This notebook has ${view.limits.maxQuizzes} quizzes, the most it keeps.` : null),
  };
  const ready = cardCounts.due + cardCounts.newCards;

  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${view.notebook.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {view.notebook.title}
        </Link>
        <h1 className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Cards and quizzes</h1>
        <p className="mt-2 text-ink-muted">
          Practise what your sources say. Every card and question comes from a passage you can open, and the cards join your daily reviews.
        </p>
      </header>

      <div className="mt-8 grid max-w-5xl items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="space-y-10 lg:order-2">
          <section aria-labelledby="quizzes-heading" className="space-y-3">
            <h2 id="quizzes-heading" className="text-lg font-semibold">
              Quizzes
            </h2>
            <JobState job={jobs.quiz} what="quiz" label="Quiz progress" />
            {quizzes.length === 0 ? (
              !quizWriting && <p className="text-ink-muted">No quizzes yet. A quiz checks your answers as you go and shows where each answer is in your sources.</p>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {quizzes.map((q) => (
                  <li key={q.id} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <Link href={`/assessments/${q.id}`} className="font-medium underline-offset-4 hover:underline">
                        {q.title}
                      </Link>
                      {q.inProgress ? <Badge tone="accent">In progress</Badge> : q.bestScore !== null ? <span className="text-sm text-ink-muted">Best {percent(q.bestScore)}</span> : null}
                    </div>
                    <p className="mt-0.5 text-sm text-ink-muted">
                      {plural(q.questionCount, 'question', 'questions')}, made {made(q.createdAt)}
                      {q.attempts > 0 ? `, taken ${q.attempts === 1 ? 'once' : `${q.attempts} times`}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-10 lg:order-1">
          {view.sources.length === 0 ? (
            <EmptyState title="No sources ready yet">Cards and quizzes can be made once a source in this notebook has finished processing.</EmptyState>
          ) : (
            <PracticeMaker view={view} blocked={blocked} />
          )}

          <section aria-labelledby="cards-heading" className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="cards-heading" className="text-lg font-semibold">
                Flashcards
              </h2>
              {cards.length > 0 && <p className="text-sm text-ink-muted">{[plural(cards.length, 'card', 'cards'), cardCounts.suspended > 0 && `${cardCounts.suspended} suspended`].filter(Boolean).join(', ')}</p>}
            </div>
            <JobState job={jobs.cards} what="cards" label="Flashcards progress" />
            {cards.length === 0 ? (
              !cardsWriting && <p className="text-ink-muted">No cards yet. Cards come back for review just before you’d forget them.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-panel bg-sunken px-4 py-3">
                  <p className="flex-1 text-sm">
                    {ready > 0 ? `${[cardCounts.due > 0 && `${cardCounts.due} due`, cardCounts.newCards > 0 && `${cardCounts.newCards} new`].filter(Boolean).join(' and ')}.` : 'All caught up with these cards.'}{' '}
                    <span className="text-ink-muted">New cards are introduced up to 20 a day across all your decks.</span>
                  </p>
                  {ready > 0 && (
                    <Button asChild size="sm">
                      <Link href={`/flashcards/review?notebook=${view.notebook.id}`}>Review these cards</Link>
                    </Button>
                  )}
                </div>
                <ul className="space-y-3" aria-label="Cards">
                  {cards.map((c) => (
                    <li key={c.id}>
                      <CardItem card={c} now={now} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
