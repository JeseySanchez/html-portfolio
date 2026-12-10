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
