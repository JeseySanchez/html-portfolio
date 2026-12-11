import { RESEARCH, decodeUtf8, looksScanned, markdownToBlocks, pdfPageToBlocks, textToBlocks, type Block, type SourceKind } from '../domain/research';

/**
 * Text extraction for Research Lab sources. Runs only in the worker (D-034): files are parsed, never
 * executed, and any failure becomes a message the learner can act on.
 */

export class ExtractionError extends Error {
  constructor(public readonly userMessage: string, internal?: string) {
    super(internal ?? userMessage);
    this.name = 'ExtractionError';
  }
}

export interface Extracted {
  blocks: Block[];
  /** Pages in the file (PDF only). */
  pages: number | null;
  /** PDF pages that had no text (likely images). */
  emptyPages: number;
  /** Title from the file's metadata, if any. */
  title: string | null;
}

export async function extract(kind: SourceKind, bytes: Uint8Array): Promise<Extracted> {
  if (kind === 'pdf') return extractPdf(bytes);
  if (kind === 'docx') return extractDocx(bytes);
  const text = decodeUtf8(bytes);
  if (text === null) throw new ExtractionError('This file isn’t plain text in UTF-8. Save it as UTF-8 text, or paste its contents instead.');
  return { blocks: kind === 'md' ? markdownToBlocks(text) : textToBlocks(text), pages: null, emptyPages: 0, title: null };
}

async function extractPdf(bytes: Uint8Array): Promise<Extracted> {
  const { getDocumentProxy, extractText, getMeta } = await import('unpdf');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // A copy: pdf.js takes ownership of (detaches) the buffer it is given.
    pdf = await getDocumentProxy(new Uint8Array(bytes), { disableFontFace: true, useSystemFonts: false, enableXfa: false });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'PasswordException') throw new ExtractionError('This PDF is password-protected. Remove the password and upload it again.', String(error));
    throw new ExtractionError('This PDF couldn’t be opened. It may be damaged; try exporting it again.', String(error));
  }
  try {
    if (pdf.numPages > RESEARCH.maxPages) {
      throw new ExtractionError(`This PDF has ${pdf.numPages} pages; the limit is ${RESEARCH.maxPages}. Split it into smaller files.`);
    }
    const { text } = await extractText(pdf, { mergePages: false });
    if (looksScanned(text)) {
      throw new ExtractionError('This PDF has no text layer: its pages are images, probably from a scanner. Export it again with text (or run it through OCR), or paste the text instead.');
    }
    let title: string | null = null;
    try {
      const meta = await getMeta(pdf);
      const raw = (meta.info as { Title?: unknown }).Title;
      if (typeof raw === 'string' && raw.trim().length >= 3) title = raw.trim().slice(0, 200);
    } catch {
      // Metadata is optional.
    }
    const blocks = text.flatMap((pageText, i) => pdfPageToBlocks(pageText, i + 1));
    const emptyPages = text.filter((t) => !/[\p{L}\p{N}]/u.test(t)).length;
    return { blocks, pages: pdf.numPages, emptyPages, title };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError('We couldn’t read the text in this PDF. Try exporting it again, or paste the text instead.', String(error));
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

async function extractDocx(bytes: Uint8Array): Promise<Extracted> {
  const mammoth = (await import('mammoth')).default;
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) }, { includeDefaultStyleMap: true, ignoreEmptyParagraphs: true });
    html = result.value;
  } catch (error) {
    throw new ExtractionError('This Word document couldn’t be opened. Save it again as .docx and upload it, or paste its text.', String(error));
  }
  return { blocks: htmlToBlocks(html), pages: null, emptyPages: 0, title: null };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** The simple HTML mammoth produces (headings, paragraphs, list items, tables) into blocks. */
export function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const re = /<(h[1-6]|p|li|td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const match of html.matchAll(re)) {
    const tag = match[1]!.toLowerCase();
    const inner = match[2]!.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n').replace(/<[^>]+>/g, '');
    const text = decodeEntities(inner).trim();
    if (!text) continue;
    if (tag[0] === 'h' && tag.length === 2) blocks.push({ type: 'heading', level: Number(tag[1]), text });
    else blocks.push({ type: 'paragraph', text: tag === 'li' ? `• ${text}` : text });
  }
  return blocks;
}
