import { Button, Notice } from '@lumen/ui';
import Link from 'next/link';
import { GenerationProgress } from '@/components/paths/generation-progress';
import type { LessonCardsView } from '@/lib/flashcard-types';
import { toGenerationStatus } from '@/lib/paths';
import { AddCard, LessonCardList, MakeCards } from './card-controls';

/** "Flashcards" under a lesson: its cards, a set being written, and ways to add more. */
export function LessonFlashcards({ view, canGenerate, now }: { view: LessonCardsView; canGenerate: boolean; now: number }) {
  const { cards, job } = view;
  const writing = job && (job.status === 'queued' || job.status === 'running');
  const reviewable = cards.filter((c) => !c.suspended).length;
  return (
    <section id="flashcards" aria-labelledby="flashcards-heading" className="mb-10 scroll-mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="flashcards-heading" className="text-lg font-semibold">
          Flashcards
        </h2>
        <Link href="/flashcards" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          All flashcards
        </Link>
      </div>
      <p className="mt-1 mb-4 max-w-[60ch] text-sm text-ink-muted">
        {cards.length === 0
          ? 'Cards bring this lesson back just before you’d forget it, so it stays with you.'
          : `${cards.length} ${cards.length === 1 ? 'card' : 'cards'} from this lesson. Each comes back for review when you’re about to forget it.`}
      </p>

      <div className="space-y-4">
        <LessonCardList cards={cards} now={now} />
        {writing && job && <GenerationProgress jobId={job.id} initial={toGenerationStatus(job)} onSuccess="refresh" label="Flashcards progress" compact />}
        {job?.status === 'failed' && <Notice tone="error">{job.error_message ?? 'The cards couldn’t be written.'}</Notice>}

        <div className="flex flex-wrap items-start gap-2">
          {reviewable > 0 && (
            <Button asChild size="sm">
              <Link href={`/flashcards/review?path=${view.pathId}`}>Review this path’s cards</Link>
            </Button>
          )}
          {!writing && canGenerate && view.aiAvailable && view.canGenerate && view.hasMaterial && (
            <MakeCards lessonId={view.lessonId} label={cards.some((c) => c.origin === 'ai') ? 'Make more cards' : 'Make cards from this lesson'} variant={cards.length === 0 ? 'primary' : 'secondary'} />
          )}
          {view.canAdd && <AddCard lessonId={view.lessonId} />}
        </div>
      </div>
    </section>
  );
}
