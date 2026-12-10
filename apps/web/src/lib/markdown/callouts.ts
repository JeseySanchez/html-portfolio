import type { BlockContent, Blockquote, DefinitionContent, Paragraph, Parent, PhrasingContent, Root, RootContent } from 'mdast';

/**
 * Lesson callouts. Generated lessons mark them GitHub-style:
 *
 *   > [!TIP]
 *   > Read the error message from the bottom up.
 *
 * The plugin turns such block quotes into `<div role="note" class="lm-callout">` with a label. A
 * [!CHECK] callout is a self-check question: the paragraph starting with "Answer:" and everything
 * after it go into a `<details>` so the answer stays hidden until the learner asks for it.
 * Unknown markers are left as ordinary block quotes.
 */
export const CALLOUT_LABELS = {
  note: 'Note',
  tip: 'Tip',
  warning: 'Watch out',
  example: 'Example',
  check: 'Check yourself',
} as const;
export type CalloutType = keyof typeof CALLOUT_LABELS;

const MARKER = /^\[!(note|tip|warning|example|check)\][ \t]*\n?/i;
const ANSWER = /^answer:\s*/i;

function labelNode(type: CalloutType): Paragraph {
  return {
    type: 'paragraph',
    data: { hName: 'p', hProperties: { className: ['lm-callout-label'] } },
    children: [{ type: 'text', value: CALLOUT_LABELS[type] }],
  };
}

function firstText(node: RootContent | undefined) {
  if (node?.type !== 'paragraph') return null;
  const first = node.children[0];
  return first?.type === 'text' ? first : null;
}

function transform(quote: Blockquote): void {
  const text = firstText(quote.children[0]);
  const match = text ? MARKER.exec(text.value) : null;
  if (!text || !match) return;
  const type = match[1]!.toLowerCase() as CalloutType;

  text.value = text.value.slice(match[0].length);
  const firstPara = quote.children[0] as Paragraph;
  // A marker on its own line leaves an empty text node (and sometimes a leading break).
  while (firstPara.children.length > 0) {
    const head = firstPara.children[0]!;
    if ((head.type === 'text' && head.value.trim() === '') || head.type === 'break') firstPara.children.shift();
    else break;
  }
  if (firstPara.children.length === 0) quote.children.shift();

  let body: (BlockContent | DefinitionContent)[] = quote.children;
  if (type === 'check') {
    const at = body.findIndex((child) => {
      const t = firstText(child);
      return t !== null && ANSWER.test(t.value);
    });
    if (at >= 0) {
      const answerText = firstText(body[at])!;
      answerText.value = answerText.value.replace(ANSWER, '');
      const summary: Paragraph = { type: 'paragraph', data: { hName: 'summary' }, children: [{ type: 'text', value: 'Show answer' }] };
      const details: Blockquote = { type: 'blockquote', data: { hName: 'details', hProperties: { className: ['lm-callout-answer'] } }, children: [summary, ...body.slice(at)] };
      body = [...body.slice(0, at), details];
    }
  }
  quote.children = [labelNode(type), ...body];
  quote.data = { hName: 'div', hProperties: { role: 'note', className: ['lm-callout', `lm-callout-${type}`] } };
}

function walk(node: Parent): void {
  for (const child of node.children as (RootContent | PhrasingContent)[]) {
    if (child.type === 'blockquote') transform(child);
    if ('children' in child) walk(child as Parent);
  }
}

export function remarkCallouts() {
  return (tree: Root) => walk(tree);
}
