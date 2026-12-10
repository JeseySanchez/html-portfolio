import Markdown from 'react-markdown';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { markdownComponents } from '../src/lib/markdown/components';
import { remarkPlugins, safeUrl } from '../src/lib/markdown/plugins';

const render = (md: string) => renderToStaticMarkup(<Markdown remarkPlugins={remarkPlugins} components={markdownComponents}>{md}</Markdown>);

describe('lesson markdown', () => {
  it('turns marked block quotes into labelled notes', () => {
    const html = render('> [!TIP]\n> Read the error from the bottom up.');
    expect(html).toContain('<div role="note" class="lm-callout lm-callout-tip">');
    expect(html).toContain('<p class="lm-callout-label">Tip</p>');
    expect(html).toContain('Read the error from the bottom up.');
    expect(html).not.toContain('[!TIP]');
  });

  it('accepts the marker on the same line as the text, in any case', () => {
    const html = render('> [!warning] Off-by-one errors are common.');
    expect(html).toContain('lm-callout-warning');
    expect(html).toContain('Off-by-one errors are common.');
  });

  it('hides the answer of a self-check until asked', () => {
    const html = render('> [!CHECK]\n> What is 2 + 2?\n>\n> Answer: 4, because addition.\n>\n> More detail.');
    expect(html).toContain('<p class="lm-callout-label">Check yourself</p>');
    expect(html).toMatch(/<details class="lm-callout-answer">\s*<summary>Show answer<\/summary>\s*<p>4, because addition.<\/p>\s*<p>More detail.<\/p>\s*<\/details>/);
    expect(html.indexOf('What is 2 + 2?')).toBeLessThan(html.indexOf('<details'));
  });

  it('leaves ordinary and unknown block quotes alone', () => {
    expect(render('> Just a quote')).toContain('<blockquote>');
    expect(render('> [!DANGER]\n> Nope')).toContain('<blockquote>');
  });

  it('never renders raw HTML, images or unsafe links', () => {
    const html = render('<script>alert(1)</script>\n\n![a chart](https://evil.example/x.png) [click](javascript:alert(1)) [docs](https://example.org/a)');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('[a chart]');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<a href="https://example.org/a" target="_blank" rel="noopener noreferrer nofollow">docs</a>');
  });

  it('demotes a stray h1 and wraps tables for horizontal scrolling', () => {
    const html = render('# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h2>Title</h2>');
    expect(html).toContain('class="lm-table-wrap"');
  });

  it('only keeps http(s) links', () => {
    expect(safeUrl('https://a.example/')).toBe('https://a.example/');
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('/relative')).toBeNull();
  });
});
