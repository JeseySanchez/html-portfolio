import { EmptyState, Notice } from '@lumen/ui';
import Link from 'next/link';
import type { MeaningNote, SearchResponse, SearchResult } from '@/lib/research-types';
import { plural } from '@/lib/paths';

function meaningLine(response: SearchResponse): string | null {
  const notes: Record<Exclude<MeaningNote, null>, string> = {
    not_configured: 'Matching words only: search by meaning isn’t set up on this server.',
    not_indexed: 'Matching words only: these sources aren’t indexed for search by meaning yet.',
    over_budget: 'Matching words only: you’ve reached this month’s AI usage limit, which search by meaning counts towards.',
    unavailable: 'Matching words only: search by meaning is unavailable right now. Try again in a minute.',
  };
  const { note } = response.meaning;
  if (note) return notes[note];
  const { total, embedded } = response.coverage;
  if (embedded < total) return `Matching words and meaning. ${embedded.toLocaleString('en')} of ${total.toLocaleString('en')} passages are indexed for meaning so far; the rest match by words only.`;
  return 'Matching words and meaning.';
}

function pages(r: SearchResult) {
  if (r.pageStart === null) return null;
  return r.pageEnd !== null && r.pageEnd !== r.pageStart ? `Pages ${r.pageStart}–${r.pageEnd}` : `Page ${r.pageStart}`;
}

function Highlighted({ snippet }: { snippet: SearchResult['snippet'] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  snippet.highlights.forEach((h, i) => {
    if (h.start > at) parts.push(snippet.text.slice(at, h.start));
    parts.push(
      <mark key={i} className="rounded-sm bg-mark px-0.5 text-mark-ink">
        {snippet.text.slice(h.start, h.end)}
      </mark>,
    );
    at = h.end;
  });
  if (at < snippet.text.length) parts.push(snippet.text.slice(at));
  return (
    <p className="mt-2 leading-relaxed">
      {snippet.leadingEllipsis && '…'}
      {parts}
      {snippet.trailingEllipsis && '…'}
    </p>
  );
}

function matchLabel(r: SearchResult) {
  if (r.matchedBy.length === 2) return 'Matches your words and meaning';
  return r.matchedBy[0] === 'words' ? 'Matches your words' : 'Close in meaning';
}

/** Passages found in a notebook, each linking to its place in the source. */
export function SearchResults({ response, error }: { response: SearchResponse | null; error?: string | null }) {
  if (error) return <Notice tone="error" title="This search didn’t run">{error}</Notice>;
  if (!response) return null;
  const line = meaningLine(response);
  return (
    <section aria-labelledby="search-heading" className="max-w-3xl">
      <h2 id="search-heading" className="text-lg font-semibold">
        {response.results.length === 0 ? 'No passages found' : `${plural(response.results.length, 'passage')} for “${response.query}”`}
      </h2>
      {line && <p className="mt-1 text-sm text-ink-muted">{line}</p>}
      {response.results.length === 0 ? (
        <EmptyState title={`Nothing in this notebook matches “${response.query}”`} className="mt-4">
          Try other words or fewer of them, or ask it as a question. Only sources that have finished processing are searched.
        </EmptyState>
      ) : (
        <ol className="mt-4 divide-y divide-line border-y border-line">
          {response.results.map((r) => {
            const where = [pages(r), r.headingPath.length ? r.headingPath.join(' › ') : null].filter(Boolean).join('. ');
            return (
              <li key={r.chunkId} className="py-4">
                <p className="text-sm">
                  <span className="font-medium">{r.sourceTitle}</span>
                  {where && <span className="text-ink-muted">. {where}</span>}
                </p>
                <Highlighted snippet={r.snippet} />
                <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                  <Link href={`/sources/${r.sourceId}?at=${r.at}&len=${r.len}`} className="font-medium text-accent underline-offset-4 hover:underline">
                    Open at this passage
                  </Link>
                  <span className="text-ink-muted">{matchLabel(r)}</span>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
