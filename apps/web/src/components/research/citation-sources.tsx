import Link from 'next/link';
import { citationPlace, passageHref } from '@/lib/markdown/cited-markdown';
import type { CitationView } from '@/lib/research-types';

/** The numbered sources under an answer or a study material: title, place, quote and a link to the passage. */
export function SourcesList({ citations, id, heading: Heading = 'h3', className }: { citations: CitationView[]; id: string; heading?: 'h2' | 'h3'; className?: string }) {
  if (citations.length === 0) return null;
  return (
    <section aria-labelledby={id} className={className ?? 'mt-4 border-t border-line pt-3'}>
      <Heading id={id} className="text-sm font-semibold">
        Sources
      </Heading>
      <ol className="mt-2 space-y-3">
        {citations.map((c) => {
          const place = citationPlace(c);
          const href = passageHref(c);
          return (
            <li key={c.ordinal} className="flex gap-3 text-sm">
              <span aria-hidden className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[0.7rem] font-semibold text-accent">
                {c.ordinal}
              </span>
              <div className="min-w-0">
                <p>
                  <span className="sr-only">Source {c.ordinal}: </span>
                  <span className="font-medium">{c.sourceTitle}</span>
                  {place && <span className="text-ink-muted">, {place}</span>}
                </p>
                <blockquote className="mt-1 line-clamp-3 border-l-2 border-line pl-2 text-ink-muted">{c.quote}</blockquote>
                {href ? (
                  <Link href={href} className="mt-1 inline-block font-medium text-accent underline-offset-4 hover:underline">
                    Open at this passage
                  </Link>
                ) : (
                  <p className="mt-1 text-ink-muted">This source was removed from the notebook.</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
