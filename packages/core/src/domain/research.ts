/**
 * Research Lab sources (R1, D-034): limits, file type detection, text normalisation, chunking and
 * the parts the reader shows. Pure functions; extraction from PDF and Word files lives in
 * `ingest/extract.ts`, which runs only in the worker.
 */

export const RESEARCH = {
  maxFileBytes: 25 * 1024 * 1024,
  maxPages: 500,
  maxSourcesPerNotebook: 50,
  maxBytesPerLearner: 1024 * 1024 * 1024,
  maxNotebooks: 100,
  maxPastedChars: 200_000,
  /** Longest normalised text kept for one source (roughly 1,500 dense pages). */
  maxTextChars: 3_000_000,
  /** A source still "uploading" after this long is treated as abandoned. */
  uploadExpiryMinutes: 120,
  /** A PDF page with fewer letters than this counts as having no text (see looksScanned). */
  minLettersPerTextPage: 20,
} as const;

export const CHUNKING = {
  version: 'chunk-v1',
  targetTokens: 600,
  maxTokens: 800,
  /** A level 1–2 heading starts a new chunk once the current one has this many tokens. */
  minTokensBeforeHeadingBreak: 150,
  /** Text repeated from the end of one chunk at the start of the next, as a share of the target. */
  overlapShare: 0.12,
  /** Reader parts for documents without pages. */
  partTargetChars: 6_000,
  partMaxChars: 12_000,
} as const;

export type SourceKind = 'pdf' | 'docx' | 'txt' | 'md' | 'text';
export type FileKind = Exclude<SourceKind, 'text'>;

export const FILE_EXTENSIONS: Record<string, FileKind> = {
  pdf: 'pdf',
  docx: 'docx',
  txt: 'txt',
  text: 'txt',
  md: 'md',
  markdown: 'md',
};

export const ACCEPT_ATTRIBUTE = '.pdf,.docx,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown';

export const CONTENT_TYPES: Record<SourceKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  text: 'text/plain; charset=utf-8',
};

export const KIND_LABELS: Record<SourceKind, string> = {
  pdf: 'PDF',
  docx: 'Word document',
  txt: 'Text file',
  md: 'Markdown',
  text: 'Pasted text',
};

/** The kind a file name claims, or null for a type Lumen doesn't read. */
export function kindFromFileName(fileName: string): FileKind | null {
  const match = /\.([a-z0-9]{1,10})$/i.exec(fileName.trim());
  return match ? (FILE_EXTENSIONS[match[1]!.toLowerCase()] ?? null) : null;
}

/** A readable title from a file name: no extension, separators as spaces. */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]{1,10}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (base || 'Untitled source').slice(0, 200);
}

/**
 * What the bytes actually are. Office files are ZIP archives; the extractor confirms the inside.
 * Text must be valid UTF-8 without NUL bytes.
 */
export function sniffKind(bytes: Uint8Array): 'pdf' | 'zip' | 'text' | 'unknown' {
  const head = bytes.subarray(0, 1024);
  const ascii = String.fromCharCode(...head.subarray(0, 1024));
  if (ascii.includes('%PDF-')) return 'pdf';
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return 'zip';
  if (decodeUtf8(bytes) !== null) return 'text';
  return 'unknown';
}

/** Decodes UTF-8 (dropping a byte-order mark), or null if the bytes aren't UTF-8 text. */
export function decodeUtf8(bytes: Uint8Array): string | null {
  if (bytes.subarray(0, 8192).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/** Does the file's content match the type its name claims? */
export function contentMatchesKind(kind: FileKind, sniffed: ReturnType<typeof sniffKind>): boolean {
  if (kind === 'pdf') return sniffed === 'pdf';
  if (kind === 'docx') return sniffed === 'zip';
  return sniffed === 'text';
}

/**
 * Cleans text for reading and search: Unicode NFC, Unix newlines, no control characters, single
 * spaces, trimmed lines and at most one blank line in a row.
 */
export function normalizeText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[  -   　\t]/g, ' ')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f​‎‏﻿￾]/g, '')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

// ---------------------------------------------------------------------------------------------
// Structure: extractors produce blocks; `assemble` turns them into one text with offsets.

export type Block = { type: 'heading'; level: number; text: string; page?: number } | { type: 'paragraph'; text: string; page?: number };

export interface OutlineEntry {
  title: string;
  level: number;
  start: number;
}

export interface Part {
  start: number;
  end: number;
  page?: number;
  title?: string;
}

interface Unit {
  start: number;
  end: number;
  page: number | null;
  headingPath: string[];
  heading: number | null;
  /** First sentence of a paragraph (chunks prefer to start here). */
  paragraphStart: boolean;
}

export interface Assembled {
  text: string;
  outline: OutlineEntry[];
  /** Start offset of each page, for paged documents (index 0 is page 1). */
  pageStarts: number[] | null;
  units: Unit[];
}

const SENTENCE_END = /(?<=[.!?…])["'”’)\]]*\s+(?=["'“‘(\[]?[\p{Lu}\p{N}])/gu;

/** Splits a paragraph into sentences, keeping offsets relative to the paragraph. */
function sentenceSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  let start = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index!;
    if (end > start) spans.push([start, end]);
    start = end + match[0].length;
  }
  if (start < text.length) spans.push([start, text.length]);
  return spans;
}

/** Splits a span longer than `maxChars` at spaces (or anywhere, for unbroken text). */
function splitLong(text: string, start: number, end: number, maxChars: number): [number, number][] {
  const out: [number, number][] = [];
  let s = start;
  while (end - s > maxChars) {
    let cut = text.lastIndexOf(' ', s + maxChars);
    if (cut <= s + maxChars / 2) cut = s + maxChars;
    out.push([s, cut]);
    s = cut;
    while (s < end && text[s] === ' ') s++;
  }
  if (end > s) out.push([s, end]);
  return out;
}

/**
 * Joins blocks into one normalised text (blocks separated by a blank line) and records each
 * sentence as a unit with its offsets, page and heading path.
 */
export function assemble(blocks: Block[], opts: { paged?: boolean; pageCount?: number } = {}): Assembled {
  const maxUnitChars = CHUNKING.maxTokens * 4;
  const pieces: string[] = [];
  const outline: OutlineEntry[] = [];
  const units: Unit[] = [];
  const pageStarts: number[] = [];
  const path: { level: number; title: string }[] = [];
  let offset = 0;

  for (const block of blocks) {
    const text = normalizeText(block.text).replace(/\n+/g, block.type === 'heading' ? ' ' : '\n');
    const page = block.page ?? null;
    if (!text) continue;
    if (pieces.length > 0) offset += 2; // the blank line between blocks
    const start = offset;
    // Pages without text start where the next page with text starts (they show as empty).
    if (opts.paged && page !== null) while (pageStarts.length < page) pageStarts.push(start);
    pieces.push(text);
    offset += text.length;

    if (block.type === 'heading') {
      const level = Math.min(6, Math.max(1, block.level));
      while (path.length > 0 && path[path.length - 1]!.level >= level) path.pop();
      path.push({ level, title: text.slice(0, 200) });
      outline.push({ title: text.slice(0, 200), level, start });
      units.push({ start, end: start + text.length, page, headingPath: path.map((p) => p.title), heading: level, paragraphStart: true });
      continue;
    }
    const headingPath = path.map((p) => p.title);
    let first = true;
    for (const [s, e] of sentenceSpans(text)) {
      for (const [a, b] of splitLong(text, s, e, maxUnitChars)) {
        units.push({ start: start + a, end: start + b, page, headingPath, heading: null, paragraphStart: first });
        first = false;
      }
    }
  }
  if (opts.paged) while (pageStarts.length < (opts.pageCount ?? pageStarts.length)) pageStarts.push(offset);
  return { text: pieces.join('\n\n'), outline, pageStarts: opts.paged ? pageStarts : null, units };
}

export interface Chunk {
  ordinal: number;
  text: string;
  tokenCount: number;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string[];
  charStart: number;
  charEnd: number;
}

/**
 * Groups sentences into chunks of about `targetTokens`, never more than `maxTokens` (plus the
 * overlap), starting a new chunk at major headings. Each chunk after the first repeats the last
 * sentences of the one before (about 12% of the target) so a passage that spans the boundary is
 * found whole in at least one chunk.
 */
export function chunkText(doc: Assembled): Chunk[] {
  const target = CHUNKING.targetTokens * 4;
  const max = CHUNKING.maxTokens * 4;
  const minBeforeHeading = CHUNKING.minTokensBeforeHeadingBreak * 4;
  const overlapChars = Math.round(target * CHUNKING.overlapShare);
  const chunks: Chunk[] = [];
  const { units, text } = doc;

  let first = 0; // first unit of the current chunk (after the overlap)
  let begin = 0; // first unit including the overlap
  const flush = (lastExclusive: number) => {
    if (lastExclusive <= begin) return;
    const a = units[begin]!;
    const z = units[lastExclusive - 1]!;
    const body = text.slice(a.start, z.end);
    const anchor = units[first]!;
    chunks.push({
      ordinal: chunks.length,
      text: body,
      tokenCount: estimateTokens(body),
      pageStart: a.page,
      pageEnd: z.page,
      headingPath: anchor.headingPath,
      charStart: a.start,
      charEnd: z.end,
    });
  };

  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!;
    const size = unit.end - units[first]!.start;
    const current = i > first ? units[i - 1]!.end - units[first]!.start : 0;
    const headingBreak = unit.heading !== null && unit.heading <= 2 && current >= minBeforeHeading;
    // Prefer to end a chunk at a paragraph; never let it pass the maximum.
    const full = i > first && (size > max || (size > target && unit.paragraphStart));
    if (i > first && (headingBreak || full)) {
      flush(i);
      // Overlap: trailing sentences of the chunk just written, unless we're at a heading.
      let overlapStart = i;
      if (!headingBreak) {
        while (overlapStart - 1 > first && units[i - 1]!.end - units[overlapStart - 1]!.start <= overlapChars && units[overlapStart - 1]!.heading === null) {
          overlapStart--;
        }
      }
      begin = overlapStart;
      first = i;
    }
  }
  flush(units.length);
  return chunks;
}

/**
 * The parts the reader shows one at a time: each page of a PDF; for other documents, sections that
 * start at headings, merged when short and split at paragraphs when long.
 */
export function buildParts(doc: Assembled): Part[] {
  const length = doc.text.length;
  if (doc.pageStarts) {
    return doc.pageStarts.map((start, i) => {
      let end = i + 1 < doc.pageStarts!.length ? doc.pageStarts![i + 1]! : length;
      while (end > start && doc.text[end - 1] === '\n') end--; // the blank line before the next page
      return { start, end, page: i + 1 };
    });
  }
  if (length === 0) return [];
  const breaks = doc.outline.filter((h) => h.level <= 2 && h.start > 0).map((h) => h.start);
  const sections: Part[] = [];
  let start = 0;
  for (const b of [...breaks, length]) {
    if (b <= start) continue;
    const heading = doc.outline.find((h) => h.start === start);
    sections.push({ start, end: b === length ? length : b - 2, ...(heading ? { title: heading.title } : {}) });
    start = b;
  }
  // Merge short sections into the next one, then split long ones at paragraph starts.
  const merged: Part[] = [];
  for (const s of sections) {
    const prev = merged[merged.length - 1];
    if (prev && prev.end - prev.start < CHUNKING.partTargetChars / 3) {
      prev.end = s.end;
      prev.title ??= s.title;
    } else merged.push({ ...s });
  }
  const paragraphStarts = doc.units.filter((u) => u.paragraphStart).map((u) => u.start);
  const parts: Part[] = [];
  for (const s of merged) {
    let a = s.start;
    let title = s.title;
    while (s.end - a > CHUNKING.partMaxChars) {
      const cut = paragraphStarts.filter((p) => p > a + CHUNKING.partTargetChars / 2 && p <= a + CHUNKING.partTargetChars).pop() ?? paragraphStarts.find((p) => p > a + CHUNKING.partTargetChars) ?? s.end;
      if (cut >= s.end) break;
      parts.push({ start: a, end: cut - 2, ...(title ? { title } : {}) });
      a = cut;
      title = title ? `${title} (continued)` : undefined;
    }
    parts.push({ start: a, end: s.end, ...(title ? { title } : {}) });
  }
  return parts;
}

/** Index of the part that contains `offset` (the last part when past the end). */
export function partIndexAt(parts: Part[], offset: number): number {
  for (let i = 0; i < parts.length; i++) if (offset <= parts[i]!.end) return i;
  return Math.max(0, parts.length - 1);
}

// ---------------------------------------------------------------------------------------------
// Plain text and Markdown into blocks.

/** Paragraphs are separated by blank lines. Lines inside a paragraph keep their breaks. */
export function textToBlocks(text: string): Block[] {
  return normalizeText(text)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ type: 'paragraph' as const, text: p }));
}

/** ATX and Setext headings become headings; fenced code stays one block; the rest is paragraphs. */
export function markdownToBlocks(markdown: string): Block[] {
  const lines = normalizeText(markdown).split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    const text = para.join('\n').trim();
    if (text) blocks.push({ type: 'paragraph', text });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceMatch = /^(```|~~~)/.exec(line);
    if (fence) {
      para.push(line);
      if (fenceMatch && line.startsWith(fence)) {
        fence = null;
        flush();
      }
      continue;
    }
    if (fenceMatch) {
      flush();
      fence = fenceMatch[1]!;
      para.push(line);
      continue;
    }
    const atx = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (atx) {
      flush();
      blocks.push({ type: 'heading', level: atx[1]!.length, text: atx[2]! });
      continue;
    }
    const next = lines[i + 1];
    if (para.length === 0 && line.trim() && next && /^(=+|-+)$/.test(next.trim()) && next.trim().length >= 2) {
      blocks.push({ type: 'heading', level: next.trim().startsWith('=') ? 1 : 2, text: line.trim() });
      i++;
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return blocks;
}

/**
 * Lines of a PDF page into paragraphs. pdf.js gives one line per text line; a new paragraph starts
 * after a blank line or after a short line that ends a sentence. Words hyphenated across lines are
 * joined.
 */
export function pdfPageToBlocks(pageText: string, page: number): Block[] {
  const lines = normalizeText(pageText).split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const blocks: Block[] = [];
  let current = '';
  const flush = () => {
    if (current.trim()) blocks.push({ type: 'paragraph', text: current.trim(), page });
    current = '';
  };
  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (!current) current = line;
    else if (/[\p{Ll}]-$/u.test(current) && /^[\p{Ll}]/u.test(line)) current = current.slice(0, -1) + line;
    else current += ` ${line}`;
    if (line.length < longest * 0.6 && /[.!?:”"’)]$/.test(line)) flush();
  }
  flush();
  return blocks;
}

/**
 * True when a PDF's text is too thin to be anything but scanned images: fewer than one page in ten
 * has a few lines of text (page numbers and running heads alone don't count).
 */
export function looksScanned(pageTexts: string[]): boolean {
  const textPages = pageTexts.filter((t) => (t.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= RESEARCH.minLettersPerTextPage).length;
  return textPages === 0 || textPages < pageTexts.length * 0.1;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// ---------------------------------------------------------------------------------------------
// Search (R2, D-035): words and meaning, fused by reciprocal rank.

export const SEARCH = {
  minQueryChars: 2,
  maxQueryChars: 300,
  /** Candidates taken from each list before fusion. */
  perListLimit: 40,
  /** Results shown. */
  resultLimit: 20,
  /** Reciprocal rank fusion constant (the usual 60: dampens the gap between first and tenth place). */
  rrfK: 60,
  snippetChars: 280,
  /** Inputs and estimated tokens per embedding request. Small enough to suit low rate limits. */
  embedInputsPerRequest: 64,
  embedTokensPerRequest: 8_000,
} as const;

export type MatchKind = 'words' | 'meaning';

export interface FusedHit {
  id: string;
  score: number;
  matchedBy: MatchKind[];
}

/**
 * Reciprocal rank fusion: each list adds 1 / (k + rank) for every passage it found. A passage found
 * by both words and meaning outranks one found by either alone at the same place.
 */
export function fuseRankings(lists: Partial<Record<MatchKind, { id: string; rank: number }[]>>, k: number = SEARCH.rrfK): FusedHit[] {
  const byId = new Map<string, FusedHit>();
  for (const kind of ['words', 'meaning'] as const) {
    for (const hit of lists[kind] ?? []) {
      const entry = byId.get(hit.id) ?? { id: hit.id, score: 0, matchedBy: [] };
      entry.score += 1 / (k + hit.rank);
      if (!entry.matchedBy.includes(kind)) entry.matchedBy.push(kind);
      byId.set(hit.id, entry);
    }
  }
  return [...byId.values()].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

const STOPWORDS = new Set(
  'a an and are as at be but by for from has have how i if in into is it its of on or that the their them then there these they this to was were what when where which who why will with you your does do did can not no'.split(' '),
);

/** The learner's search words, lower-cased, without common words, for highlighting. */
export function queryTerms(query: string): string[] {
  const words = query.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
  const out: string[] = [];
  for (const w of words) {
    const word = w.replace(/['’]s$/, '');
    if (word.length < 2 || STOPWORDS.has(word) || out.includes(word)) continue;
    out.push(word);
  }
  return out.slice(0, 12);
}

/** A rough English stem, so "membranes" highlights for "membrane" and "crossing" for "cross". */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 4) return w;
  for (const suffix of ['ations', 'ation', 'ings', 'ing', 'ies', 'ied', 'ers', 'er', 'es', 'ed', 'ly', 's']) {
    if (suffix === 's' && /(ss|us|is)$/.test(w)) continue;
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) return w.slice(0, -suffix.length);
  }
  return w;
}

export interface Snippet {
  text: string;
  /** Offset of `text` inside the passage. */
  start: number;
  /** Ranges inside `text` to highlight. */
  highlights: { start: number; end: number }[];
  leadingEllipsis: boolean;
  trailingEllipsis: boolean;
}

/**
 * The part of a passage that best shows why it matched: the window with the most distinct search
 * words, cut at word boundaries. With no word matches (a match by meaning), the passage opening.
 */
export function buildSnippet(passage: string, terms: string[], maxChars: number = SEARCH.snippetChars): Snippet {
  const stems = terms.map(stem);
  const words = [...passage.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ start: m.index, end: m.index + m[0].length, stem: stem(m[0]) }));
  const related = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
  const hits = words.filter((w) => stems.some((s) => related(w.stem, s)));

  let windowStart = 0;
  if (hits.length > 0 && passage.length > maxChars) {
    let best = { score: -1, start: 0 };
    for (const first of hits) {
      const start = Math.max(0, first.start - Math.floor(maxChars * 0.25));
      const inside = hits.filter((h) => h.start >= start && h.end <= start + maxChars);
      const score = new Set(inside.map((h) => h.stem)).size * 10 + inside.length;
      if (score > best.score) best = { score, start };
    }
    windowStart = best.start;
  }
  let start = windowStart;
  let end = Math.min(passage.length, start + maxChars);
  if (start > 0) {
    const space = passage.indexOf(' ', start);
    if (space !== -1 && space < start + 30) start = space + 1;
  }
  if (end < passage.length) {
    const space = passage.lastIndexOf(' ', end);
    if (space > start + maxChars / 2) end = space;
  }
  const text = passage.slice(start, end).replace(/\s+$/, '');
  const highlights = hits.filter((h) => h.start >= start && h.end <= start + text.length).map((h) => ({ start: h.start - start, end: h.end - start }));
  return { text, start, highlights, leadingEllipsis: start > 0, trailingEllipsis: start + text.length < passage.length };
}

/** What is sent to the embedding model for one passage: its heading path gives it context. */
export function embeddingInput(passage: { text: string; heading_path: string[] }): string {
  const path = passage.heading_path.filter(Boolean).join(' › ');
  return path ? `${path}\n\n${passage.text}` : passage.text;
}

/** Splits inputs into requests of at most `maxInputs` items and roughly `maxTokens` tokens each. */
export function packBatches<T>(items: T[], tokens: (item: T) => number, maxInputs: number = SEARCH.embedInputsPerRequest, maxTokens: number = SEARCH.embedTokensPerRequest): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let total = 0;
  for (const item of items) {
    const t = tokens(item);
    if (current.length > 0 && (current.length >= maxInputs || total + t > maxTokens)) {
      batches.push(current);
      current = [];
      total = 0;
    }
    current.push(item);
    total += t;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
