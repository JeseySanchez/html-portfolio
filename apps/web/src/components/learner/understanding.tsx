import { cn } from '@lumen/ui';
import Link from 'next/link';
import type { ConceptUnderstanding, PathUnderstanding } from '@/lib/learner-types';

const STEPS = ['introduced', 'practicing', 'proficient', 'mastered'] as const;
const stepOf = (state: ConceptUnderstanding['state']) => (state === 'unseen' ? 0 : STEPS.indexOf(state) + 1);

/** Four steps from "introduced" to "mastered"; the label carries the meaning, the steps only echo it. */
export function StateSteps({ concept }: { concept: Pick<ConceptUnderstanding, 'state' | 'label' | 'explain'> }) {
  const step = stepOf(concept.state);
  const review = concept.explain?.needsReview;
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="flex gap-0.5">
        {STEPS.map((s, i) => (
          <span key={s} className={cn('h-1.5 w-4 rounded-full', i < step ? (review ? 'bg-mark' : 'bg-accent') : 'bg-sunken ring-1 ring-line ring-inset')} />
        ))}
      </span>
      <span className={cn('text-sm', concept.state === 'unseen' ? 'text-ink-muted' : 'font-medium')}>{concept.label}</span>
    </span>
  );
}

/** The short version for the path page: counts and a link to the full list. */
export function UnderstandingSummary({ view }: { view: PathUnderstanding }) {
  const { counts, concepts } = view;
  if (concepts.length === 0) return null;
  const practised = counts.practicing + counts.proficient + counts.mastered;
  const parts = [
    counts.mastered && `${counts.mastered} mastered`,
    counts.proficient && `${counts.proficient} proficient`,
    counts.practicing && `${counts.practicing} being practised`,
  ].filter(Boolean);
  const review = concepts.filter((c) => c.explain?.needsReview).length;
  return (
    <section aria-labelledby="understanding" className="mt-6 rounded-panel border border-line p-5 sm:p-6">
      <h2 id="understanding" className="font-semibold">
        What you know
      </h2>
      <p className="mt-1 max-w-[65ch] text-ink-muted">
        {practised === 0
          ? `This path covers ${concepts.length} concepts. Quizzes show how well each one has settled.`
          : `Of ${concepts.length} concepts: ${parts.join(', ')}.${review ? ` ${review} ${review === 1 ? 'needs' : 'need'} review.` : ''}`}
      </p>
      <div className="mt-3 flex max-w-md gap-px overflow-hidden rounded-full" aria-hidden>
        {(['mastered', 'proficient', 'practicing', 'introduced', 'unseen'] as const).map((s) =>
          counts[s] ? (
            <span
              key={s}
              className={cn('h-1.5', s === 'mastered' ? 'bg-accent' : s === 'proficient' ? 'bg-accent/60' : s === 'practicing' ? 'bg-accent/30' : 'bg-sunken')}
              style={{ flexGrow: counts[s] }}
            />
          ) : null,
        )}
      </div>
      <Link href={`/paths/${view.path.id}/understanding`} className="mt-4 inline-block text-sm text-accent underline underline-offset-4">
        See each concept
      </Link>
    </section>
  );
}

/** Every concept in the path, by module, with its state and the reason for it. */
export function UnderstandingList({ view }: { view: PathUnderstanding }) {
  return (
    <ol className="space-y-10">
      {view.modules.map((m, i) => {
        const concepts = view.concepts.filter((c) => c.moduleId === m.id);
        if (concepts.length === 0) return null;
        return (
          <li key={m.id} aria-labelledby={`m-${m.id}`}>
            <p className="text-sm text-ink-muted">Module {i + 1}</p>
            <h2 id={`m-${m.id}`} className="text-lg font-semibold">
              {m.title}
            </h2>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {concepts.map((c) => (
                <li key={c.id} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
                  <div className="min-w-0">
                    <h3 className="font-medium">{c.name}</h3>
                    <p className="mt-1 text-sm text-ink-muted">
                      {c.explain?.summary ??
                        (c.state === 'introduced' ? 'You’ve opened the lesson. A quiz will show how well it has settled.' : 'Not started yet.')}{' '}
                      <Link href={`/lessons/${c.lesson.id}`} className="whitespace-nowrap text-accent underline underline-offset-4">
                        {c.state === 'unseen' ? 'Open' : 'Review'} “{c.lesson.title}”
                      </Link>
                    </p>
                  </div>
                  <div className="sm:pt-0.5 sm:text-right">
                    <StateSteps concept={c} />
                  </div>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
