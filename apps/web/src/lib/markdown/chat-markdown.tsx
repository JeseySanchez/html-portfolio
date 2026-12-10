'use client';
import Markdown from 'react-markdown';
import { markdownComponents } from './components';
import { rehypeMath, remarkPlugins } from './plugins';

/** Tutor answers: same safe renderer as lessons, with math once the answer is complete. */
export function ChatMarkdown({ markdown, streaming }: { markdown: string; streaming: boolean }) {
  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={streaming ? undefined : rehypeMath} components={markdownComponents}>
      {markdown}
    </Markdown>
  );
}
