'use client';
import { useId } from 'react';
import Markdown from 'react-markdown';
import { citedMarkdown, type ChipCitation } from './citations';
import { rehypeMath, remarkPlugins } from './plugins';

export type { ChipCitation } from './citations';

/**
 * An answer from a notebook's sources. Citation markers ([[n]]) become numbered chips that open the
 * source at the cited sentences; [[?]] marks a claim whose citation didn't check out; paragraphs the
 * model labels "Beyond your sources:" are set apart (see citations.tsx).
 */
export function CitedMarkdown({ markdown, citations, streaming }: { markdown: string; citations: ChipCitation[]; streaming: boolean }) {
  const nonce = useId().replace(/[^a-z0-9]/gi, '');
  const { source, components } = citedMarkdown(markdown, citations, nonce);
  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={streaming ? undefined : rehypeMath} components={components}>
      {source}
    </Markdown>
  );
}
