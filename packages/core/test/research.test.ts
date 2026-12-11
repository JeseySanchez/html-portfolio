import { describe, expect, it } from 'vitest';
import {
  assemble,
  buildParts,
  chunkText,
  CHUNKING,
  contentMatchesKind,
  kindFromFileName,
  looksScanned,
  markdownToBlocks,
  normalizeText,
  partIndexAt,
  pdfPageToBlocks,
  sniffKind,
  textToBlocks,
  titleFromFileName,
} from '../src/domain';

const enc = (s: string) => new TextEncoder().encode(s);
const sentence = (i: number) => `Sentence number ${i} explains one small idea about cell biology in plain words.`;
const paragraph = (from: number, n: number) => Array.from({ length: n }, (_, k) => sentence(from + k)).join(' ');

describe('source files', () => {
  it('reads kinds from names and checks them against the content', () => {
    expect(kindFromFileName('Notes.PDF')).toBe('pdf');
    expect(kindFromFileName('a.markdown')).toBe('md');
    expect(kindFromFileName('virus.exe')).toBeNull();
    expect(kindFromFileName('noextension')).toBeNull();
    expect(titleFromFileName('chapter_3_cells.pdf')).toBe('chapter 3 cells');

    expect(sniffKind(enc('%PDF-1.7\n...'))).toBe('pdf');
    expect(sniffKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]))).toBe('zip');
    expect(sniffKind(enc('# Plain text, café'))).toBe('text');
    expect(sniffKind(new Uint8Array([0xff, 0xfe, 0x00, 0x41]))).toBe('unknown');
    expect(contentMatchesKind('pdf', 'text')).toBe(false);
    expect(contentMatchesKind('txt', 'text')).toBe(true);
    expect(contentMatchesKind('docx', 'zip')).toBe(true);
  });

  it('normalises whitespace, newlines and control characters', () => {
    expect(normalizeText('  a\r\nb\t\tc\u0000 \n\n\n\nd e  ')).toBe('a\nb c\n\nd e');
  });
});

describe('structure', () => {
  it('finds Markdown headings and keeps code fences together', () => {
    const blocks = markdownToBlocks('# Title\n\nIntro text.\n\n```\n# not a heading\n\ncode\n```\n\nSetext\n---\n\nMore.');
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'paragraph', 'heading', 'paragraph']);
    expect(blocks[2]!.text).toContain('# not a heading');
    expect(blocks[3]).toMatchObject({ type: 'heading', level: 2, text: 'Setext' });
  });

  it('rebuilds PDF paragraphs from lines and joins hyphenated words', () => {
    const page = 'The mitochondrion is the power-\nhouse of the cell and makes most of its\nenergy supply.\nA new paragraph begins here and runs on\nfor a while.';
    const blocks = pdfPageToBlocks(page, 3);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.text).toBe('The mitochondrion is the powerhouse of the cell and makes most of its energy supply.');
    expect(blocks[0]!.page).toBe(3);
  });

  it('detects PDFs without a text layer', () => {
    expect(looksScanned(['', ' ', '12'])).toBe(true);
    expect(looksScanned([paragraph(0, 3), ''])).toBe(false);
  });

  it('records offsets, outline and pages that match the text', () => {
    const doc = assemble(
      [
        { type: 'heading', level: 1, text: 'Cells', page: 1 },
        { type: 'paragraph', text: 'First. Second one.', page: 1 },
        { type: 'paragraph', text: 'Page three text.', page: 3 },
      ],
      { paged: true, pageCount: 4 },
    );
    expect(doc.text).toBe('Cells\n\nFirst. Second one.\n\nPage three text.');
    expect(doc.outline).toEqual([{ title: 'Cells', level: 1, start: 0 }]);
    for (const u of doc.units) expect(doc.text.slice(u.start, u.end).trim()).toBe(doc.text.slice(u.start, u.end));
    expect(doc.units.map((u) => doc.text.slice(u.start, u.end))).toEqual(['Cells', 'First.', 'Second one.', 'Page three text.']);
    expect(doc.pageStarts).toEqual([0, 27, 27, doc.text.length]);
    const parts = buildParts(doc);
    expect(parts).toHaveLength(4);
    expect(doc.text.slice(parts[0]!.start, parts[0]!.end)).toBe('Cells\n\nFirst. Second one.');
    expect(parts[1]!.end - parts[1]!.start).toBe(0); // page 2 has no text
    expect(doc.text.slice(parts[2]!.start, parts[2]!.end)).toBe('Page three text.');
    expect(partIndexAt(parts, 30)).toBe(2);
  });
});

describe('chunking', () => {
  const blocks = [
    { type: 'heading' as const, level: 1, text: 'Introduction' },
    ...Array.from({ length: 6 }, (_, p) => ({ type: 'paragraph' as const, text: paragraph(p * 10, 10) })),
    { type: 'heading' as const, level: 2, text: 'Membranes' },
    ...Array.from({ length: 6 }, (_, p) => ({ type: 'paragraph' as const, text: paragraph(100 + p * 10, 10) })),
  ];
  const doc = assemble(blocks);
  const chunks = chunkText(doc);

  it('covers the whole text in order, with slices that match their offsets', () => {
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks[0]!.charStart).toBe(0);
    expect(chunks.at(-1)!.charEnd).toBe(doc.text.length);
    chunks.forEach((c, i) => {
      expect(c.ordinal).toBe(i);
      expect(c.text).toBe(doc.text.slice(c.charStart, c.charEnd));
      if (i > 0) expect(c.charStart).toBeLessThanOrEqual(chunks[i - 1]!.charEnd + 2);
    });
  });

  it('keeps chunks near the target size and overlaps neighbours', () => {
    for (const c of chunks) expect(c.tokenCount).toBeLessThanOrEqual(CHUNKING.maxTokens * 1.2);
    const middle = chunks.slice(1, -1);
    for (const c of middle) expect(c.tokenCount).toBeGreaterThan(CHUNKING.minTokensBeforeHeadingBreak);
    const overlapping = chunks.filter((c, i) => i > 0 && c.charStart < chunks[i - 1]!.charEnd);
    expect(overlapping.length).toBeGreaterThan(0);
    for (const c of overlapping) {
      const prev = chunks[c.ordinal - 1]!;
      expect(prev.charEnd - c.charStart).toBeLessThanOrEqual(CHUNKING.targetTokens * 4 * CHUNKING.overlapShare);
    }
  });

  it('starts a new chunk at a major heading and records the heading path', () => {
    const membranes = chunks.find((c) => c.text.startsWith('Membranes'));
    expect(membranes).toBeDefined();
    expect(membranes!.headingPath).toEqual(['Introduction', 'Membranes']);
    expect(chunks[0]!.headingPath).toEqual(['Introduction']);
  });

  it('splits very long unbroken text', () => {
    const long = assemble(textToBlocks('x'.repeat(10_000)));
    const pieces = chunkText(long);
    expect(pieces.length).toBeGreaterThanOrEqual(3);
    for (const p of pieces) expect(p.text.length).toBeLessThanOrEqual(CHUNKING.maxTokens * 4);
  });

  it('makes reader parts from sections for documents without pages', () => {
    const parts = buildParts(doc);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts[0]!.start).toBe(0);
    expect(parts.at(-1)!.end).toBe(doc.text.length);
    for (const p of parts) expect(p.end - p.start).toBeLessThanOrEqual(CHUNKING.partMaxChars);
    expect(parts.some((p) => p.title === 'Membranes')).toBe(true);
  });

  it('handles empty text', () => {
    const empty = assemble([]);
    expect(chunkText(empty)).toEqual([]);
    expect(buildParts(empty)).toEqual([]);
  });
});
