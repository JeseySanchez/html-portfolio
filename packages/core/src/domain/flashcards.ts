import { z } from 'zod';

// Flashcards (F11, D-030). Pure: shared by services and the browser. The scheduler itself lives in
// ./srs (server only).

export const CARD_FRONT_MAX = 1000;
export const CARD_BACK_MAX = 2000;
/** Cards on one lesson; the database also caps cards per learner. */
export const CARDS_PER_LESSON = 200;
/** AI card sets per lesson ("Make more" is refused after this). */
export const MAX_AI_CARD_SETS = 3;
/** Cards the AI writes per set. */
export const AI_CARDS_PER_SET = 8;
/** New cards introduced per day across all decks (reviews of seen cards are never capped). */
export const NEW_CARDS_PER_DAY = 20;
/** Cards sent to the browser at a time during a review session. */
export const REVIEW_BATCH = 30;

export type CardType = 'basic' | 'cloze';
export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export const CARD_STATES: CardState[] = ['new', 'learning', 'review', 'relearning'];
export const cardStateOf = (state: number): CardState => CARD_STATES[state] ?? 'new';
export const CARD_STATE_LABEL: Record<CardState, string> = { new: 'New', learning: 'Learning', review: 'Review', relearning: 'Relearning' };

const CLOZE = /\{\{([^{}]+?)\}\}/g;

/** The parts of a cloze sentence with exactly one {{hidden part}}, or null if it isn't one. */
export function clozeParts(front: string): { before: string; hidden: string; after: string } | null {
  const matches = [...front.matchAll(CLOZE)];
  if (matches.length !== 1) return null;
  const m = matches[0]!;
  const hidden = m[1]!.trim();
  if (hidden.length === 0) return null;
  const before = front.slice(0, m.index);
  const after = front.slice(m.index! + m[0].length);
  if (before.includes('{{') || after.includes('{{') || before.includes('}}') || after.includes('}}')) return null;
  return { before, hidden, after };
}

const tidy = (s: string) => s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();

export const cardInputSchema = z
  .object({
    type: z.enum(['basic', 'cloze']).default('basic'),
    front: z
      .string()
      .transform(tidy)
      .pipe(z.string().min(1, 'Write the front of the card.').max(CARD_FRONT_MAX, `Keep the front under ${CARD_FRONT_MAX} characters.`)),
    back: z
      .string()
      .optional()
      .transform((v) => tidy(v ?? ''))
      .pipe(z.string().max(CARD_BACK_MAX, `Keep the back under ${CARD_BACK_MAX} characters.`)),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'basic' && c.back.length === 0) ctx.addIssue({ code: 'custom', path: ['back'], message: 'Write the answer on the back.' });
    if (c.type === 'cloze' && !clozeParts(c.front)) {
      ctx.addIssue({ code: 'custom', path: ['front'], message: 'Wrap exactly one part of the sentence in {{double braces}} to hide it.' });
    }
  });
export type CardInput = z.infer<typeof cardInputSchema>;

// ---------------------------------------------------------------------------
// AI-written cards (mirrors packages/ai FlashcardsSchema)
// ---------------------------------------------------------------------------

export interface FlashcardDraft {
  cards: { type: CardType; front: string; back: string; concept_keys: string[] }[];
}

export interface NormalizedCard {
  type: CardType;
  front: string;
  back: string;
  conceptKeys: string[];
}

/**
 * Validates generated cards. Invalid cards are dropped (cards are independent, so one bad card
 * shouldn't cost a repair round); the set is rejected only if too few good cards remain.
 */
export function normalizeFlashcards(draft: FlashcardDraft, opts: { conceptKeys: string[]; existingFronts: string[]; minCards: number }) {
  const known = new Set(opts.conceptKeys);
  const seen = new Set(opts.existingFronts.map((f) => f.toLowerCase().replace(/\s+/g, ' ').trim()));
  const cards: NormalizedCard[] = [];
  const problems: string[] = [];
  draft.cards.forEach((c, i) => {
    const n = i + 1;
    const parsed = cardInputSchema.safeParse({ type: c.type, front: c.front, back: c.back });
    if (!parsed.success) {
      problems.push(`Card ${n}: ${parsed.error.issues[0]!.message}`);
      return;
    }
    const key = parsed.data.front.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) {
      problems.push(`Card ${n} repeats another card.`);
      return;
    }
    seen.add(key);
    const conceptKeys = [...new Set(c.concept_keys.filter((k) => known.has(k)))].slice(0, 3);
    if (known.size > 0 && conceptKeys.length === 0) {
      problems.push(`Card ${n} has no valid concept key.`);
      return;
    }
    cards.push({ ...parsed.data, conceptKeys });
  });
  return { cards, problems, ok: cards.length >= opts.minCards };
}

/** How a review rating counts as learner-model evidence (retrieval): Again 0, Hard 0.6, Good/Easy 1. */
export const RATING_OUTCOME: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0.6, 3: 1, 4: 1 };
