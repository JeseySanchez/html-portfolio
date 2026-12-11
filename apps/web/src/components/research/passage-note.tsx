import type { PassageView } from '@lumen/core/domain';
import Link from 'next/link';

/** "Page 3" or "pages 3–4" for a passage, or null when the source has no pages. */
export function passagePlace(p: { pageStart: number | null; pageEnd: number | null }) {
  if (p.pageStart === null) return null;
  return p.pageEnd !== null && p.pageEnd !== p.pageStart ? `pages ${p.pageStart}–${p.pageEnd}` : `page ${p.pageStart}`;
}

/** The reader, opened at the passage (null once the source was removed). */
export const passageLink = (p: PassageView) => (p.sourceId ? `/sources/${p.sourceId}?at=${p.at}&len=${p.len}` : null);

/**
 * Where a card or question came from: the source, the quoted passage and a link that opens the
 * reader at it. Shown after the answer is revealed, never before (it would give the answer away).
 */
export function PassageNote({ passage, className }: { passage: PassageView; className?: string }) {
  const place = passagePlace(passage);
  const href = passageLink(passage);
  return (
    <figure className={className ?? 'rounded-panel border border-line px-4 py-3 text-sm'}>
      <figcaption>
        <span className="text-ink-muted">From </span>
        <span className="font-medium">{passage.sourceTitle}</span>
        {place && <span className="text-ink-muted">, {place}</span>}
      </figcaption>
      <blockquote className="mt-1.5 line-clamp-4 border-l-2 border-line-strong pl-2.5 text-ink-muted">{passage.quote}</blockquote>
      {href ? (
        <Link href={href} className="mt-1.5 inline-block font-medium text-accent underline-offset-4 hover:underline">
          Open at this passage
        </Link>
      ) : (
        <p className="mt-1.5 text-ink-muted">This source was removed from the notebook.</p>
      )}
    </figure>
  );
}
