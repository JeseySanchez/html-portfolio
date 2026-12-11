/**
 * Answers grounded in a notebook's sources (R3, D-036): passages are split into sentence blocks,
 * the model cites block ranges, and every citation is checked against what was actually sent before
 * it is shown. Pure functions; the service does the I/O.
 */

export const ANSWERS = {
  /** Passages retrieved per question (plan decision A: retrieval for every question, ~8k tokens). */
  passages: 12,
  /** A block shorter than this joins the next one (headings, list markers, "Fig. 2"). */
  minBlockChars: 25,
  maxBlocksPerPassage: 40,
  questionMaxChars: 2000,
  conversationLimit: 100,
  /** An answer still "streaming" after this long was abandoned. */
  staleReplySec: 300,
} as const;

export interface TextBlock {
  text: string;
  /** Offsets inside the passage. Blocks are contiguous: joined, they are the passage. */
  start: number;
  end: number;
}

/**
 * Splits a passage into sentence blocks, the smallest unit the model can cite. Short pieces join
 * the next sentence, and very long passages get fewer, longer blocks.
 */
export function citableBlocks(passage: string, maxBlocks: number = ANSWERS.maxBlocksPerPassage): TextBlock[] {
  if (!passage) return [];
  const cuts = [0];
  const boundary = /(?:[.!?…]["'”’)\]]*\s+(?=["“'‘(\[]?[\p{Lu}\p{N}])|\n\s*\n\s*|\n(?=\s*(?:[-*•]|\d+[.)])\s))/gu;
  for (const m of passage.matchAll(boundary)) {
    const at = m.index + m[0].length;
    if (at < passage.length) cuts.push(at);
  }
  let blocks: TextBlock[] = [];
  for (let i = 0; i < cuts.length; i++) {
    const start = cuts[i]!;
    const end = cuts[i + 1] ?? passage.length;
    blocks.push({ text: passage.slice(start, end), start, end });
  }
  blocks = mergeShort(blocks, ANSWERS.minBlockChars);
  while (blocks.length > maxBlocks) blocks = mergePairs(blocks);
  return blocks;
}

function join(a: TextBlock, b: TextBlock): TextBlock {
  return { text: a.text + b.text, start: a.start, end: b.end };
}

function mergeShort(blocks: TextBlock[], min: number): TextBlock[] {
  const out: TextBlock[] = [];
  let carry: TextBlock | null = null;
  for (const block of blocks) {
    const current: TextBlock = carry ? join(carry, block) : block;
    carry = null;
    if (current.text.trim().length < min) carry = current;
    else out.push(current);
  }
  if (carry) {
    const last = out.pop();
    out.push(last ? join(last, carry) : carry);
  }
  return out;
}

function mergePairs(blocks: TextBlock[]): TextBlock[] {
  const out: TextBlock[] = [];
  for (let i = 0; i < blocks.length; i += 2) out.push(blocks[i + 1] ? join(blocks[i]!, blocks[i + 1]!) : blocks[i]!);
  return out;
}

/** A passage as it was sent with the question. */
export interface SentPassage {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  /** Where the passage starts in the source's text. */
  charStart: number;
  blocks: TextBlock[];
}

/** How a passage is titled for the model: source, then page or section. */
export function passageTitle(p: { sourceTitle: string; pageStart: number | null; pageEnd: number | null; headingPath: string[] }): string {
  const where =
    p.pageStart !== null ? (p.pageEnd !== null && p.pageEnd !== p.pageStart ? `pages ${p.pageStart}–${p.pageEnd}` : `page ${p.pageStart}`) : p.headingPath.filter(Boolean).join(' › ');
  return (where ? `${p.sourceTitle}, ${where}` : p.sourceTitle).slice(0, 300);
}

export interface ModelCitation {
  resultIndex: number;
  startBlock: number;
  endBlock: number;
  citedText: string;
}

export interface CheckedCitation {
  ordinal: number;
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  /** The cited sentences' offsets in the source text (trailing whitespace trimmed). */
  charStart: number;
  charEnd: number;
  quote: string;
}

const squash = (s: string) => s.replace(/\s+/g, '');

/**
 * Checks one citation: it must point at a passage sent with this question, at blocks that exist, and
 * its quoted text must be exactly those blocks. Returns the source range, or null.
 */
export function checkCitation(c: ModelCitation, sent: SentPassage[]): Omit<CheckedCitation, 'ordinal'> | null {
  const passage = sent[c.resultIndex];
  if (!passage || !Number.isInteger(c.startBlock) || !Number.isInteger(c.endBlock)) return null;
  if (c.startBlock < 0 || c.endBlock <= c.startBlock || c.endBlock > passage.blocks.length) return null;
  const cited = passage.blocks.slice(c.startBlock, c.endBlock);
  const text = cited.map((b) => b.text).join('');
  if (!c.citedText || squash(text) !== squash(c.citedText)) return null;
  const quote = text.trim();
  if (!quote) return null;
  const lead = text.length - text.trimStart().length;
  const start = passage.charStart + cited[0]!.start + lead;
  return {
    chunkId: passage.chunkId,
    sourceId: passage.sourceId,
    sourceTitle: passage.sourceTitle,
    pageStart: passage.pageStart,
    pageEnd: passage.pageEnd,
    charStart: start,
    charEnd: start + quote.length,
    quote,
  };
}

export interface AnswerBlock {
  text: string;
  citations: ModelCitation[];
}

/** Marker for citation n in stored answers, and for a claim whose citations all failed. */
export const citeMarker = (n: number) => `[[${n}]]`;
export const UNSUPPORTED_MARKER = '[[?]]';

/**
 * Builds the stored answer: the model's text with a marker after each cited block, the checked
 * citations numbered in order of first use (the same passage range keeps one number), and how many
 * citations were dropped.
 */
export function assembleAnswer(blocks: AnswerBlock[], sent: SentPassage[]) {
  const citations: CheckedCitation[] = [];
  const byKey = new Map<string, number>();
  let dropped = 0;
  let content = '';
  for (const block of blocks) {
    const numbers: number[] = [];
    for (const raw of block.citations) {
      const checked = checkCitation(raw, sent);
      if (!checked) {
        dropped++;
        continue;
      }
      const key = `${checked.chunkId}:${checked.charStart}:${checked.charEnd}`;
      let n = byKey.get(key);
      if (n === undefined) {
        n = citations.length + 1;
        byKey.set(key, n);
        citations.push({ ordinal: n, ...checked });
      }
      if (!numbers.includes(n)) numbers.push(n);
    }
    // Marker-like text the model wrote itself must not be mistaken for a citation.
    const text = defuseMarkers(block.text);
    const markers = numbers.length > 0 ? numbers.map(citeMarker).join('') : block.citations.length > 0 ? UNSUPPORTED_MARKER : '';
    // Markers go after the claim, before any trailing space or line break.
    const body = text.replace(/\s+$/, '');
    content += markers ? `${body}${markers}${text.slice(body.length)}` : text;
  }
  return { content: content.trim(), citations, dropped };
}

/** Removes citation markers, e.g. for earlier answers sent back as context. */
export function stripMarkers(content: string): string {
  return content.replace(/\[\[(?:\d+|\?)\]\]/g, '');
}

/** Learner-written text that looks like a marker is defused, so it can't fake a citation. */
export function defuseMarkers(text: string): string {
  return text.replace(/\[\[(\d+|\?)\]\]/g, '[ [$1] ]');
}

/**
 * The retrieval query for a question. A short follow-up ("why?", "and the second one?") borrows the
 * previous question's words so retrieval still finds the topic.
 */
export function retrievalQuery(question: string, previousQuestion: string | null): string {
  const words = question.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 6 || !previousQuestion) return question.trim().slice(0, 300);
  return `${previousQuestion.trim()} ${question.trim()}`.slice(0, 300);
}

/** What the learner can ask for. Values match the research prompt's modes (@lumen/ai). */
export const RESEARCH_MODE_OPTIONS = [
  { value: 'ask', label: 'Ask a question', placeholder: 'Ask anything your sources might answer' },
  { value: 'summarise', label: 'Summarise', placeholder: 'What should be summarised? For example: the main argument of chapter 3' },
  { value: 'compare', label: 'Compare sources', placeholder: 'Compare them on what? For example: how each defines osmosis' },
  { value: 'contradictions', label: 'Find contradictions', placeholder: 'About which topic? For example: dates and causes of the war' },
  { value: 'concepts', label: 'Key concepts', placeholder: 'For which topic? For example: membrane transport' },
] as const;
export type ResearchModeOption = (typeof RESEARCH_MODE_OPTIONS)[number]['value'];
export const RESEARCH_MODE_VALUES = RESEARCH_MODE_OPTIONS.map((m) => m.value) as [ResearchModeOption, ...ResearchModeOption[]];
