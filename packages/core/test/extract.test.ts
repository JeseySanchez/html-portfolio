import { describe, expect, it } from 'vitest';
import { ExtractionError, extract, htmlToBlocks } from '../src/ingest/extract';
import { makeDocx, makePdf } from './fixtures/files';

describe('extraction', () => {
  it('reads PDF text page by page, with the title from metadata', async () => {
    const pdf = makePdf([['Chapter one', 'Cells are the basic unit of life.'], [], ['Membranes control what enters a cell.']], 'Cell Biology Notes');
    const out = await extract('pdf', pdf);
    expect(out.pages).toBe(3);
    expect(out.emptyPages).toBe(1);
    expect(out.title).toBe('Cell Biology Notes');
    const text = out.blocks.map((b) => `${b.page}:${b.text}`).join('|');
    expect(text).toContain('Cells are the basic unit of life.');
    expect(out.blocks.find((b) => b.text.includes('Membranes'))!.page).toBe(3);
  });

  it('explains scanned and damaged PDFs', async () => {
    await expect(extract('pdf', makePdf([[], []]))).rejects.toThrow(/no text layer/);
    const broken = new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf');
    const error = await extract('pdf', broken).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExtractionError);
    expect((error as ExtractionError).userMessage).toMatch(/couldn’t be opened|couldn’t read/);
  });

  it('reads Word documents with headings', async () => {
    const out = await extract('docx', makeDocx(['# Photosynthesis', 'Plants turn light into chemical energy.', 'Chlorophyll & light.']));
    expect(out.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Photosynthesis' },
      { type: 'paragraph', text: 'Plants turn light into chemical energy.' },
      { type: 'paragraph', text: 'Chlorophyll & light.' },
    ]);
    await expect(extract('docx', makeDocx([]).subarray(0, 40))).rejects.toThrow(ExtractionError);
  });

  it('reads Markdown and rejects text that is not UTF-8', async () => {
    const out = await extract('md', new TextEncoder().encode('# Title\n\nBody text.'));
    expect(out.blocks[0]).toMatchObject({ type: 'heading', text: 'Title' });
    await expect(extract('txt', new Uint8Array([0xc3, 0x28]))).rejects.toThrow(/UTF-8/);
  });

  it('turns HTML lists and entities into text', () => {
    expect(htmlToBlocks('<ul><li>One &amp; <strong>two</strong></li></ul><p>&#x2014;&lt;b&gt;</p>')).toEqual([
      { type: 'paragraph', text: '• One & two' },
      { type: 'paragraph', text: '—<b>' },
    ]);
  });
});
