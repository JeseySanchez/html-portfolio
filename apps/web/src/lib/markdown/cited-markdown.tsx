'use client';
import { cn } from '@lumen/ui';
import { Children, isValidElement, useId, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import { markdownComponents } from './components';
import { rehypeMath, remarkPlugins, safeUrl } from './plugins';

export interface ChipCitation {
  ordinal: number;
  sourceId: string | null;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  at: number;
  len: number;
}

const BEYOND = 'Beyond your sources:';

export function citationPlace(c: { pageStart: number | null; pageEnd: number | null }) {
  if (c.pageStart === null) return null;
  return c.pageEnd !== null && c.pageEnd !== c.pageStart ? `pages ${c.pageStart}–${c.pageEnd}` : `page ${c.pageStart}`;
}

export const passageHref = (c: ChipCitation) => (c.sourceId ? `/sources/${c.sourceId}?at=${c.at}&len=${c.len}` : null);

function startsWithBeyond(children: ReactNode): boolean {
  const first = Children.toArray(children)[0];
  if (typeof first === 'string') return first.trimStart().startsWith(BEYOND);
  if (isValidElement<{ children?: ReactNode }>(first)) return startsWithBeyond(first.props.children);
  return false;
}

/**
 * An answer from a notebook's sources. Citation markers ([[n]]) become numbered chips that open the
 * source at the cited sentences; [[?]] marks a claim whose citation didn't check out; paragraphs the
 * model labels "Beyond your sources:" are set apart. Marker links carry a per-render nonce, so links
 * the model writes itself can never pose as citations.
 */
export function CitedMarkdown({ markdown, citations, streaming }: { markdown: string; citations: ChipCitation[]; streaming: boolean }) {
  const nonce = useId().replace(/[^a-z0-9]/gi, '');
  const prefix = `#lumen-cite-${nonce}-`;
  const source = markdown.replace(/\[\[(\d+|\?)\]\]/g, (_m, n: string) => `[${n}](${prefix}${n === '?' ? 'x' : n})`);
  const byOrdinal = new Map(citations.map((c) => [c.ordinal, c]));

  const components: Components = {
    ...markdownComponents,
    a(props) {
      const href = props.href ?? '';
      if (href.startsWith(prefix)) {
        const key = href.slice(prefix.length);
        if (key === 'x') {
          return (
            <span
              className="ml-0.5 inline-flex items-center rounded-full border border-dashed border-line-strong px-1.5 align-[0.1em] text-[0.7rem] font-medium leading-4 text-ink-muted"
              title="The citation for this claim didn’t match your sources, so it was removed."
            >
              <span aria-hidden>?</span>
              <span className="sr-only">(not confirmed by your sources)</span>
            </span>
          );
        }
        const c = byOrdinal.get(Number(key));
        if (!c) return null;
        const place = citationPlace(c);
        const label = `Source ${c.ordinal}: ${c.sourceTitle}${place ? `, ${place}` : ''}`;
        const target = passageHref(c);
        const chip = 'ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 align-[0.1em] text-[0.7rem] font-semibold leading-4 text-accent no-underline';
        return target ? (
          <a href={target} className={cn(chip, 'hover:bg-accent hover:text-accent-ink focus-visible:outline-2')} aria-label={label} title={label}>
            {c.ordinal}
          </a>
        ) : (
          <span className={cn(chip, 'bg-sunken text-ink-muted')} title={`${label} (removed)`}>
            <span aria-hidden>{c.ordinal}</span>
            <span className="sr-only">{`(${label}, removed from the notebook)`}</span>
          </span>
        );
      }
      // Any other link: web links only, opened in a new tab (as in lessons and the tutor).
      const url = href ? safeUrl(href) : null;
      if (!url) return <span>{props.children}</span>;
      return (
        <a href={url} target="_blank" rel="noopener noreferrer nofollow">
          {props.children}
        </a>
      );
    },
    p({ children }) {
      if (startsWithBeyond(children)) {
        return <p className="my-3 border-l-2 border-line-strong pl-3 text-ink-muted">{children}</p>;
      }
      return <p>{children}</p>;
    },
  };

  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={streaming ? undefined : rehypeMath} components={components}>
      {source}
    </Markdown>
  );
}
