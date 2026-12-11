import 'server-only';
import rehypeShikiFromHighlighter from '@shikijs/rehype/core';
import { randomUUID } from 'node:crypto';
import { MarkdownAsync } from 'react-markdown';
import { createHighlighter, type Highlighter } from 'shiki';
import { citedMarkdown, type ChipCitation } from './citations';
import { markdownComponents } from './components';
import { rehypeHeadingIds, rehypeMath, remarkPlugins } from './plugins';

let highlighter: Promise<Highlighter> | undefined;
/** One highlighter per server process; languages load on first use. */
function getHighlighter() {
  highlighter ??= createHighlighter({ themes: ['github-light', 'github-dark'], langs: [] });
  return highlighter;
}

/**
 * Full lesson rendering (server only): Markdown, GFM tables, KaTeX math, Shiki code, callouts. A lesson
 * written from a notebook's sources passes its citations, and its markers become chips.
 */
export async function LessonMarkdown({ markdown, citations }: { markdown: string; citations?: ChipCitation[] }) {
  const hl = await getHighlighter();
  const cited = citations ? citedMarkdown(markdown, citations, randomUUID().replace(/-/g, '')) : null;
  return (
    <MarkdownAsync
      remarkPlugins={remarkPlugins}
      rehypePlugins={[
        rehypeHeadingIds,
        ...rehypeMath,
        [
          rehypeShikiFromHighlighter,
          hl,
          { themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: 'light', lazy: true, fallbackLanguage: 'text', addLanguageClass: true },
        ],
      ]}
      components={cited?.components ?? markdownComponents}
    >
      {cited?.source ?? markdown}
    </MarkdownAsync>
  );
}
