import { Button } from '@lumen/ui';
import Link from 'next/link';
import type { NextMovesView } from '@/lib/next-move-types';
import { actionHref, actionVerb } from '@/lib/next-moves';

type Action = NextMovesView['actions'][number];

/** The reason, plus the time it takes when the reason doesn't already say. */
function Detail({ action }: { action: Action }) {
  return (
    <>
      {action.reason}
      {action.kind !== 'continue_lesson' && <span className="text-ink-subtle"> About {action.minutes} min.</span>}
    </>
  );
}

/**
 * "Your next move" for one path (F14): the top-ranked action with its reason, then up to three
 * alternatives. Every reason comes from the learner's own results, not from AI.
 */
export function NextMoves({ view, headingLevel = 'h2', label = 'Your next move' }: { view: NextMovesView; headingLevel?: 'h2' | 'h3'; label?: string }) {
  const Heading = headingLevel;
  const [top, ...alternatives] = view.actions;

  if (!top) {
    return (
      <section aria-labelledby="next-move" className="rounded-panel border border-line bg-surface p-5 sm:p-6">
        <Heading id="next-move" className="text-sm font-medium text-ink-muted">
          {label}
        </Heading>
        {/* With a lesson left there is always an action, so no actions means the path is finished. */}
        <p className="mt-2 text-lg font-semibold">You’ve finished this path.</p>
        <p className="mt-1 max-w-[60ch] text-ink-muted">Every lesson is read, no cards are due and nothing needs another look. Come back when cards are due to keep it fresh.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="next-move" className="rounded-panel border border-line bg-surface p-5 sm:p-6">
      <Heading id="next-move" className="text-sm font-medium text-ink-muted">
        {label}
      </Heading>
      <p className="mt-2 text-xl font-semibold leading-snug">{top.title}</p>
      <p className="mt-2 max-w-[62ch] text-ink-muted">
        <Detail action={top} />
      </p>
      <Button asChild className="mt-4">
        <Link href={actionHref(view.path.id, top)}>{actionVerb(top)}</Link>
      </Button>

      {alternatives.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink-muted">Or instead</p>
          <ul className="mt-2 divide-y divide-line">
            {alternatives.map((a) => (
              <li key={a.key} className="py-3 first:pt-1 last:pb-0">
                <Link href={actionHref(view.path.id, a)} className="font-medium underline-offset-4 outline-focus hover:underline">
                  {a.title}
                </Link>
                <p className="mt-0.5 max-w-[62ch] text-sm text-ink-muted">
                  <Detail action={a} />
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
