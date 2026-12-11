import { cardInputSchema, type CardType } from './flashcards';
import { normalizeAssessment, type AssessmentDraft, type NormalizedQuestion } from './assessments';

/**
 * Flashcards and quizzes written from a notebook's sources (R4b, D-038). Pure: shared by services and
 * tests. The model names a passage and copies a quote for every card and question; `locateQuote`
 * finds that quote in the passage text, so what is saved always points at real source text.
 */

export const PRACTICE = {
  cardsPerSet: 20,
  /** A card set with fewer good cards than this is rejected (and retried). */
  minCards: 8,
  quizQuestions: 10,
  /** A quiz with fewer grounded questions than this after the repair round is rejected. */
  minQuestions: 6,
  /** AI card sets and quizzes kept per notebook. */
  maxCardSets: 10,
  maxQuizzes: 10,
  focusMaxChars: 500,
  quoteMinChars: 12,
  quoteMaxChars: 400,
  /** Earlier fronts or stems sent so a new set covers other things. */
  avoidItems: 60,
} as const;

export type PracticeKind = 'cards' | 'quiz';

/** A passage sent to the model: a contiguous piece of one source. */
export interface PracticePassage {
  /** 1-based number the model refers to. */
  n: number;
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  /** Offset of `text` in the source's full text. */
  charStart: number;
  text: string;
}

/** Where a checked quote sits in its source. */
export interface GroundedPassage {
  sourceId: string;
  chunkId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  charStart: number;
  charEnd: number;
  /** The source's own text at those offsets (not the model's copy). */
  quote: string;
}

const FOLD: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '‚': "'",
  '′': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '″': '"',
  '‐': '-',
  '‑': '-',
  '‒': '-',
  '–': '-',
  '—': '-',
  '−': '-',
  '­': '',
  '​': '',
};

/** Lower-cased text with whitespace runs collapsed and typographic marks folded, plus a map back to the original offsets. */
function fold(text: string): { s: string; map: number[] } {
  let s = '';
  const map: number[] = [];
  let space = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (!space) {
        s += ' ';
        map.push(i);
        space = true;
      }
      continue;
    }
    const folded = FOLD[ch] ?? ch.toLowerCase();
    for (const c of folded) {
      s += c;
      map.push(i);
    }
    if (folded.length > 0) space = false;
  }
  if (s.endsWith(' ')) {
    s = s.slice(0, -1);
    map.pop();
  }
  return { s, map };
}

/** The quote as the model wrote it, without wrapping quotation marks. */
function bareQuote(quote: string): string {
  return quote.trim().replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '').trim();
}

/**
 * Finds `quote` in `text`, ignoring case, spacing and curly-versus-straight punctuation. Returns the
 * offsets in `text`, or null when the quote is not there, is too short to mean anything, or was
 * shortened with an ellipsis.
 */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const q = bareQuote(quote);
  if (q.length < PRACTICE.quoteMinChars || q.length > PRACTICE.quoteMaxChars) return null;
  if (/\.\.\.|…/.test(q)) return null;
  const needle = fold(q).s;
  if (needle.length < PRACTICE.quoteMinChars) return null;
  const hay = fold(text);
  const at = hay.s.indexOf(needle);
  if (at < 0) return null;
  return { start: hay.map[at]!, end: hay.map[at + needle.length - 1]! + 1 };
}

/** Checks one item's passage number and quote; returns where it is in the source, or why not. */
export function groundItem(item: { passage: number; quote: string }, passages: PracticePassage[]): GroundedPassage | string {
  const passage = Number.isInteger(item.passage) ? passages[item.passage - 1] : undefined;
  if (!passage || passage.n !== item.passage) return `passage ${item.passage} doesn't exist`;
  const found = locateQuote(passage.text, item.quote);
  if (!found) return `its quote is not in passage ${item.passage} word for word`;
  return {
    sourceId: passage.sourceId,
    chunkId: passage.chunkId,
    sourceTitle: passage.sourceTitle,
    pageStart: passage.pageStart,
    pageEnd: passage.pageEnd,
    charStart: passage.charStart + found.start,
    charEnd: passage.charStart + found.end,
    quote: passage.text.slice(found.start, found.end),
  };
}

const normalKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export interface SourceCardDraft {
  cards: { type: CardType; front: string; back: string; passage: number; quote: string }[];
}

export interface GroundedCard {
  type: CardType;
  front: string;
  back: string;
  passage: GroundedPassage;
}

/**
 * Validates generated source cards. A card that is malformed, repeats another, or whose quote is not
 * in its passage is dropped; the set is rejected only if too few good cards remain.
 */
export function normalizeSourceCards(draft: SourceCardDraft, opts: { passages: PracticePassage[]; existingFronts: string[]; minCards?: number; maxCards?: number }) {
  const seen = new Set(opts.existingFronts.map(normalKey));
  const cards: GroundedCard[] = [];
  const problems: string[] = [];
  draft.cards.forEach((c, i) => {
    const n = i + 1;
    const parsed = cardInputSchema.safeParse({ type: c.type, front: c.front, back: c.back });
    if (!parsed.success) {
      problems.push(`Card ${n}: ${parsed.error.issues[0]!.message}`);
      return;
    }
    const key = normalKey(parsed.data.front);
    if (seen.has(key)) {
      problems.push(`Card ${n} repeats another card.`);
      return;
    }
    const grounded = groundItem(c, opts.passages);
    if (typeof grounded === 'string') {
      problems.push(`Card ${n}: ${grounded}.`);
      return;
    }
    seen.add(key);
    cards.push({ type: parsed.data.type, front: parsed.data.front, back: parsed.data.back, passage: grounded });
  });
  const kept = cards.slice(0, opts.maxCards ?? PRACTICE.cardsPerSet);
  return { cards: kept, problems, ok: kept.length >= (opts.minCards ?? PRACTICE.minCards) };
}

export interface SourceQuizDraft {
  title: string;
  questions: (Omit<AssessmentDraft['questions'][number], 'concept_keys'> & { passage: number; quote: string })[];
}

export type GroundedQuestion = NormalizedQuestion & { passage: GroundedPassage };

/**
 * Validates a generated source quiz with the course quiz rules (no concepts), then checks each
 * question's passage. `problems` feed the repair round; `questions` are the ones that passed both.
 */
export function normalizeSourceQuiz(draft: SourceQuizDraft, opts: { passages: PracticePassage[]; expectedCount?: number; avoidStems?: string[]; shuffle?: <T>(items: T[]) => T[] }) {
  const expectedCount = opts.expectedCount ?? PRACTICE.quizQuestions;
  const base = normalizeAssessment({ title: draft.title, questions: draft.questions.map((q) => ({ ...q, concept_keys: [] })) }, { expectedCount, conceptKeys: [], shuffle: opts.shuffle });
  const problems = [...base.problems];
  // The course rules flag a question's problems without always dropping it (a course quiz is saved
  // only when there are none). Here a quiz can be saved without its flawed questions, so drop them.
  const flagged = new Set(base.problems.map((p) => /^Question (\d+)\b/.exec(p)?.[1]).filter((n) => n !== undefined).map((n) => Number(n) - 1));
  const earlier = new Set((opts.avoidStems ?? []).map(normalKey));
  const questions: GroundedQuestion[] = [];
  for (const q of base.questions) {
    if (flagged.has(q.index)) continue;
    const raw = draft.questions[q.index]!;
    const grounded = groundItem(raw, opts.passages);
    if (typeof grounded === 'string') {
      problems.push(`Question ${q.index + 1}: ${grounded}.`);
      continue;
    }
    if (earlier.has(normalKey(q.prompt.stem))) {
      problems.push(`Question ${q.index + 1} repeats a question from an earlier quiz.`);
      continue;
    }
    questions.push({ ...q, passage: grounded });
  }
  return { title: base.title, questions, problems };
}

/** The title of a card set or quiz when the model gives none: the single source or the notebook. */
export function practiceAbout(notebookTitle: string, sourceTitles: string[]): string {
  return sourceTitles.length === 1 ? sourceTitles[0]! : notebookTitle;
}

/** A card's or question's source passage as the browser shows it (null when the item has none). */
export interface PassageView {
  /** Null once the source was removed from the notebook: the quote stays, without a link. */
  sourceId: string | null;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  at: number;
  len: number;
  quote: string;
}

export function passageView(r: {
  source_id: string | null;
  source_title: string | null;
  page_start: number | null;
  page_end: number | null;
  char_start: number | null;
  char_end: number | null;
  quote: string | null;
}): PassageView | null {
  if (r.quote === null || r.source_title === null || r.char_start === null || r.char_end === null) return null;
  return { sourceId: r.source_id, sourceTitle: r.source_title, pageStart: r.page_start, pageEnd: r.page_end, at: r.char_start, len: r.char_end - r.char_start, quote: r.quote };
}
