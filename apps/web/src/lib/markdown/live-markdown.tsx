'use client';
import { withoutCitationMarkers } from '@lumen/core/domain';
import Markdown from 'react-markdown';
import { markdownComponents } from './components';
import { rehypeHeadingIds, remarkPlugins } from './plugins';

/**
 * Lightweight renderer for text that is still arriving. Skips math typesetting and code highlighting
 * (they need the complete text); the page switches to the full server render when the lesson is ready.
 * Citation markers of a lesson written from sources are hidden until then.
 */
export function LiveMarkdown({ markdown }: { markdown: string }) {
  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={[rehypeHeadingIds]} components={markdownComponents}>
      {withoutCitationMarkers(markdown)}
    </Markdown>
  );
}
