import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { markdownComponents } from './components';
import { rehypeMath } from './plugins';

/**
 * Short generated text (a question, an answer option): the same safe Markdown and math as lessons,
 * without block wrappers, so it can sit inside a label or a heading.
 */
export function InlineMarkdown({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={rehypeMath} components={{ ...markdownComponents, p: ({ children }) => <>{children}</> }}>
      {text}
    </Markdown>
  );
}

/** A question stem: may contain several paragraphs, lists or a code block. */
export function StemMarkdown({ text }: { text: string }) {
  return (
    <div className="lm-lesson lm-chat" data-font="sans">
      <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={rehypeMath} components={markdownComponents}>
        {text}
      </Markdown>
    </div>
  );
}
