import { HeadingSlugger } from '@lumen/core/domain';
import type { Element, Root, RootContent } from 'hast';
import type { Options } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { remarkCallouts } from './callouts';

/** KaTeX: never trust input (no \href, \htmlClass…), cap sizes, render errors inline instead of throwing. */
export const KATEX_OPTIONS = { throwOnError: false, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 500, output: 'htmlAndMathml' } as const;

export const remarkPlugins: NonNullable<Options['remarkPlugins']> = [remarkGfm, remarkMath, remarkCallouts];
export const rehypeMath: NonNullable<Options['rehypePlugins']> = [[rehypeKatex, KATEX_OPTIONS]];

/** Only web links are kept; anything else (javascript:, data:, relative paths) is dropped. */
export function safeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function textOf(node: RootContent | Root): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) return node.children.map((c) => textOf(c as RootContent)).join('');
  return '';
}

/**
 * Gives every section heading a stable id ("s-the-median"), so notes and bookmarks can link back
 * to the section and the reader can jump to it. Ids are computed from the heading text, in order.
 */
export function rehypeHeadingIds() {
  return (tree: Root) => {
    const slugger = new HeadingSlugger();
    const visit = (node: Root | Element) => {
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        if (/^h[1-3]$/.test(child.tagName)) child.properties = { ...child.properties, id: slugger.slug(textOf(child)) };
        else visit(child);
      }
    };
    visit(tree);
  };
}
