import 'server-only';
import rehypeShikiFromHighlighter from '@shikijs/rehype/core';
import { MarkdownAsync } from 'react-markdown';
import { createHighlighter, type Highlighter } from 'shiki';
import { markdownComponents } from './components';
import { rehypeHeadingIds, rehypeMath, remarkPlugins } from './plugins';

let highlighter: Promise<Highlighter> | undefined;
/** One highlighter per server process; languages load on first use. */
function getHighlighter() {
  highlighter ??= createHighlighter({ themes: ['github-light', 'github-dark'], langs: [] });
  return highlighter;
}

/** Full lesson rendering (server only): Markdown, GFM tables, KaTeX math, Shiki code, callouts. */
export async function LessonMarkdown({ markdown }: { markdown: string }) {
  const hl = await getHighlighter();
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
      components={markdownComponents}
    >
      {markdown}
    </MarkdownAsync>
  );
}
