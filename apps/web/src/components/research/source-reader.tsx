import { Button } from '@lumen/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ReaderView } from '@/lib/research-types';
import { ScrollToMark } from './scroll-to-mark';

type Ready = Extract<ReaderView, { ready: true }>;

const MARK_ID = 'passage';

/** Splits the part's text into paragraphs, wrapping the highlighted range (which may span several). */
function paragraphs(text: string, highlight: Ready['highlight']): ReactNode[] {
  const out: ReactNode[] = [];
  let offset = 0;
  let marked = false;
  for (const [i, para] of text.split('\n\n').entries()) {
    const start = offset;
    const end = start + para.length;
    offset = end + 2;
    if (!highlight || highlight.end <= start || highlight.start >= end) {
      out.push(<p key={i}>{para}</p>);
      continue;
    }
    const a = Math.max(0, highlight.start - start);
    const b = Math.min(para.length, highlight.end - start);
    const first = !marked;
    marked = true;
    out.push(
      <p key={i}>
        {para.slice(0, a)}
        <mark id={first ? MARK_ID : undefined} tabIndex={first ? -1 : undefined} className="rounded-sm bg-mark px-0.5 text-mark-ink focus:outline-none">
          {para.slice(a, b)}
        </mark>
        {para.slice(b)}
      </p>,
    );
  }
  return out;
}

function partLabel(view: Ready, index: number) {
  return view.paged ? `Page ${index + 1}` : `Part ${index + 1}`;
}

export function SourcePager({ view, position }: { view: Ready; position: 'top' | 'bottom' }) {
  if (view.parts <= 1) return null;
  const href = (n: number) => `/sources/${view.source.id}?part=${n}`;
  const prev = view.index > 0 ? view.index : null; // 1-based number of the previous part
  const next = view.index + 2 <= view.parts ? view.index + 2 : null;
  return (
    <nav aria-label={position === 'top' ? 'Pages' : 'Pages (end)'} className="flex items-center justify-between gap-3">
      {prev ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={href(prev)} rel="prev">
            <ChevronLeft aria-hidden className="size-4" /> {partLabel(view, prev - 1)}
          </Link>
        </Button>
      ) : (
        <span />
      )}
      <span className="text-sm text-ink-muted">
        {partLabel(view, view.index)} of {view.parts}
      </span>
      {next ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={href(next)} rel="next">
            {partLabel(view, next - 1)} <ChevronRight aria-hidden className="size-4" />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** One page or section of a source, as extracted text, with the cited passage highlighted. */
export function SourceReader({ view }: { view: Ready }) {
  const empty = view.text.trim().length === 0;
  return (
    <div className="space-y-6">
      <SourcePager view={view} position="top" />
      <article aria-label={view.part?.title ?? partLabel(view, view.index)} className="lm-lesson space-y-4 whitespace-pre-line leading-relaxed">
        {view.part?.title && !view.paged && view.index > 0 && <p className="text-sm text-ink-muted">{view.part.title}</p>}
        {empty ? <p className="text-ink-muted">{view.paged ? 'This page has no text. It may be an image or a blank page.' : 'This part has no text.'}</p> : paragraphs(view.text, view.highlight)}
      </article>
      {view.highlight && <ScrollToMark id={MARK_ID} />}
      <SourcePager view={view} position="bottom" />
    </div>
  );
}

/** The document's headings, each opening the part it starts in. */
export function SourceOutline({ view }: { view: Ready }) {
  if (view.outline.length < 2) return null;
  return (
    <nav aria-labelledby="outline-heading">
      <h2 id="outline-heading" className="text-sm font-medium text-ink-muted">
        Contents
      </h2>
      <ol className="mt-2 space-y-1 text-sm">
        {view.outline.map((o, i) => (
          <li key={i} style={{ paddingLeft: `${(Math.min(o.level, 4) - 1) * 0.75}rem` }}>
            <Link
              href={`/sources/${view.source.id}?part=${o.part}`}
              aria-current={o.part === view.index + 1 ? 'location' : undefined}
              className="block rounded-control px-2 py-1 text-ink-muted hover:bg-sunken hover:text-ink aria-[current]:font-medium aria-[current]:text-ink"
            >
              {o.title}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
