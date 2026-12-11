import { sql } from 'kysely';
import type { Executor } from '../client';
import { passageValues, type NewPassage } from './passages';

// Flashcards (F11, D-030). Card text is the learner's own: services write it as the learner
// (asUser) and RLS limits every statement to their own cards. Schedules, reviews and concept links
// are written by services only (asSystem).

const CARD_COLUMNS = [
  'flashcards.id',
  'flashcards.lesson_id',
  'flashcards.path_id',
  'flashcards.type',
  'flashcards.front',
  'flashcards.back',
  'flashcards.origin',
  'flashcards.suspended',
  'flashcards.created_at',
  'flashcards.updated_at',
  'flashcards.notebook_id',
  'flashcards.source_id',
  'flashcards.chunk_id',
  'flashcards.source_title',
  'flashcards.page_start',
  'flashcards.page_end',
  'flashcards.char_start',
  'flashcards.char_end',
  'flashcards.quote',
] as const;
const SCHEDULE_COLUMNS = [
  'card_schedules.state',
  'card_schedules.due_at',
  'card_schedules.stability',
  'card_schedules.difficulty',
  'card_schedules.elapsed_days',
  'card_schedules.scheduled_days',
  'card_schedules.learning_steps',
  'card_schedules.reps',
  'card_schedules.lapses',
  'card_schedules.last_review_at',
  'card_schedules.version',
] as const;

export type CardInsert = { userId: string; lessonId: string; pathId: string; type: 'basic' | 'cloze'; front: string; back: string };

/** A card written by the learner (asUser: RLS forces origin 'manual'). */
export async function createCard(db: Executor, input: CardInsert) {
  return db
    .insertInto('flashcards')
    .values({ user_id: input.userId, lesson_id: input.lessonId, path_id: input.pathId, type: input.type, front: input.front, back: input.back })
    .returning(['id', 'lesson_id', 'path_id', 'type', 'front', 'back', 'origin', 'suspended', 'created_at', 'updated_at'])
    .executeTakeFirstOrThrow();
}

/** AI-written cards with their concept links (asSystem). */
export async function insertAiCards(db: Executor, input: { userId: string; lessonId: string; pathId: string; jobId: string; cards: (Omit<CardInsert, 'userId' | 'lessonId' | 'pathId'> & { conceptIds: string[] })[] }) {
  if (input.cards.length === 0) return [];
  const rows = await db
    .insertInto('flashcards')
    .values(
      input.cards.map((c) => ({
        user_id: input.userId,
        lesson_id: input.lessonId,
        path_id: input.pathId,
        type: c.type,
        front: c.front,
        back: c.back,
        origin: 'ai' as const,
        generation_job_id: input.jobId,
      })),
    )
    .returning(['id'])
    .execute();
  const links = rows.flatMap((r, i) => [...new Set(input.cards[i]!.conceptIds)].map((conceptId) => ({ card_id: r.id, concept_id: conceptId })));
  if (links.length > 0) await db.insertInto('flashcard_concepts').values(links).onConflict((oc) => oc.doNothing()).execute();
  return rows.map((r) => r.id);
}

/** AI-written cards from a notebook's sources, each with its passage (asSystem). */
export async function insertSourceCards(db: Executor, input: { userId: string; notebookId: string; jobId: string; cards: { type: 'basic' | 'cloze'; front: string; back: string; passage: NewPassage }[] }) {
  if (input.cards.length === 0) return [];
  const rows = await db
    .insertInto('flashcards')
    .values(
      input.cards.map((c) => ({
        user_id: input.userId,
        notebook_id: input.notebookId,
        type: c.type,
        front: c.front,
        back: c.back,
        origin: 'ai' as const,
        generation_job_id: input.jobId,
        ...passageValues(c.passage),
      })),
    )
    .returning(['id'])
    .execute();
  return rows.map((r) => r.id);
}

export async function getCard(db: Executor, userId: string, cardId: string) {
  return db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .select([...CARD_COLUMNS, ...SCHEDULE_COLUMNS])
    .where('flashcards.user_id', '=', userId)
    .where('flashcards.id', '=', cardId)
    .executeTakeFirst();
}

export async function updateCard(db: Executor, userId: string, cardId: string, patch: { front?: string; back?: string; suspended?: boolean }) {
  return db
    .updateTable('flashcards')
    .set(patch)
    .where('user_id', '=', userId)
    .where('id', '=', cardId)
    .returning(['id', 'lesson_id', 'path_id', 'notebook_id', 'type', 'front', 'back', 'origin', 'suspended', 'created_at', 'updated_at'])
    .executeTakeFirst();
}

export async function deleteCard(db: Executor, userId: string, cardId: string) {
  const row = await db.deleteFrom('flashcards').where('user_id', '=', userId).where('id', '=', cardId).returning(['id', 'lesson_id', 'notebook_id']).executeTakeFirst();
  return row ?? null;
}

/** Cards of one lesson, one path or one notebook, newest first, with their schedule. */
export async function listCards(db: Executor, userId: string, scope: { lessonId: string } | { pathId: string } | { notebookId: string }) {
  let q = db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .leftJoin('lessons', 'lessons.id', 'flashcards.lesson_id')
    .select([...CARD_COLUMNS, ...SCHEDULE_COLUMNS, 'lessons.title as lesson_title'])
    .where('flashcards.user_id', '=', userId);
  if ('lessonId' in scope) q = q.where('flashcards.lesson_id', '=', scope.lessonId);
  else if ('pathId' in scope) q = q.where('flashcards.path_id', '=', scope.pathId);
  else q = q.where('flashcards.notebook_id', '=', scope.notebookId);
  return q.orderBy('flashcards.created_at', 'desc').orderBy('flashcards.id', 'desc').execute();
}

export async function countForLesson(db: Executor, userId: string, lessonId: string) {
  const row = await db
    .selectFrom('flashcards')
    .select((eb) => [eb.fn.countAll<string>().as('n'), eb.fn.count<string>('generation_job_id').distinct().as('ai_sets')])
    .where('user_id', '=', userId)
    .where('lesson_id', '=', lessonId)
    .executeTakeFirstOrThrow();
  return { cards: Number(row.n), aiSets: Number(row.ai_sets) };
}

export async function countForNotebook(db: Executor, userId: string, notebookId: string) {
  const row = await db
    .selectFrom('flashcards')
    .select((eb) => [eb.fn.countAll<string>().as('n'), eb.fn.count<string>('generation_job_id').distinct().as('ai_sets')])
    .where('user_id', '=', userId)
    .where('notebook_id', '=', notebookId)
    .executeTakeFirstOrThrow();
  return { cards: Number(row.n), aiSets: Number(row.ai_sets) };
}

/** Fronts of a notebook's newest cards, so a new set asks about other things. */
export async function notebookFronts(db: Executor, userId: string, notebookId: string, limit: number) {
  const rows = await db.selectFrom('flashcards').select('front').where('user_id', '=', userId).where('notebook_id', '=', notebookId).orderBy('created_at', 'desc').limit(limit).execute();
  return rows.map((r) => r.front);
}

/** Fronts of a lesson's cards, so a new AI set asks about other things. */
export async function lessonFronts(db: Executor, userId: string, lessonId: string, limit: number) {
  const rows = await db.selectFrom('flashcards').select('front').where('user_id', '=', userId).where('lesson_id', '=', lessonId).orderBy('created_at', 'desc').limit(limit).execute();
  return rows.map((r) => r.front);
}

/**
 * Per path: cards due now (learning or review), new cards not yet seen, and the total, counting
 * only cards that are not suspended.
 */
export async function deckCounts(db: Executor, userId: string, now: Date) {
  const rows = await db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .innerJoin('learning_paths', 'learning_paths.id', 'flashcards.path_id')
    .select((eb) => [
      'flashcards.path_id',
      'learning_paths.title as path_title',
      eb.fn.countAll<string>().as('total'),
      sql<string>`count(*) filter (where card_schedules.state > 0 and card_schedules.due_at <= ${now} and not flashcards.suspended)`.as('due'),
      sql<string>`count(*) filter (where card_schedules.state = 0 and not flashcards.suspended)`.as('new_cards'),
      sql<string>`count(*) filter (where flashcards.suspended)`.as('suspended'),
      sql<Date | null>`min(card_schedules.due_at) filter (where card_schedules.state > 0 and not flashcards.suspended)`.as('next_due'),
    ])
    .where('flashcards.user_id', '=', userId)
    .groupBy(['flashcards.path_id', 'learning_paths.title'])
    .orderBy('learning_paths.title')
    .execute();
  // The inner join on learning_paths keeps lesson cards only, so path_id is set.
  return rows.map((r) => ({ pathId: r.path_id!, pathTitle: r.path_title, total: Number(r.total), due: Number(r.due), newCards: Number(r.new_cards), suspended: Number(r.suspended), nextDue: r.next_due }));
}

/** The same counts per notebook (cards written from sources). */
export async function notebookDeckCounts(db: Executor, userId: string, now: Date) {
  const rows = await db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .innerJoin('notebooks', 'notebooks.id', 'flashcards.notebook_id')
    .select((eb) => [
      'notebooks.id as notebook_id',
      'notebooks.title as notebook_title',
      eb.fn.countAll<string>().as('total'),
      sql<string>`count(*) filter (where card_schedules.state > 0 and card_schedules.due_at <= ${now} and not flashcards.suspended)`.as('due'),
      sql<string>`count(*) filter (where card_schedules.state = 0 and not flashcards.suspended)`.as('new_cards'),
      sql<string>`count(*) filter (where flashcards.suspended)`.as('suspended'),
      sql<Date | null>`min(card_schedules.due_at) filter (where card_schedules.state > 0 and not flashcards.suspended)`.as('next_due'),
    ])
    .where('flashcards.user_id', '=', userId)
    .groupBy(['notebooks.id', 'notebooks.title'])
    .orderBy('notebooks.title')
    .execute();
  return rows.map((r) => ({ notebookId: r.notebook_id, notebookTitle: r.notebook_title, total: Number(r.total), due: Number(r.due), newCards: Number(r.new_cards), suspended: Number(r.suspended), nextDue: r.next_due }));
}

export type ReviewScope = { pathId?: string; notebookId?: string };

/** Cards due now (learning/review), most overdue first. */
export async function dueCards(db: Executor, userId: string, opts: ReviewScope & { now: Date; limit: number }) {
  let q = db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .leftJoin('lessons', 'lessons.id', 'flashcards.lesson_id')
    .leftJoin('notebooks', 'notebooks.id', 'flashcards.notebook_id')
    .select([...CARD_COLUMNS, ...SCHEDULE_COLUMNS, 'lessons.title as lesson_title', 'notebooks.title as notebook_title'])
    .where('flashcards.user_id', '=', userId)
    .where('flashcards.suspended', '=', false)
    .where('card_schedules.state', '>', 0)
    .where('card_schedules.due_at', '<=', opts.now);
  if (opts.pathId) q = q.where('flashcards.path_id', '=', opts.pathId);
  if (opts.notebookId) q = q.where('flashcards.notebook_id', '=', opts.notebookId);
  return q.orderBy('card_schedules.due_at').orderBy('flashcards.id').limit(opts.limit).execute();
}

/** New cards in the order they were made (lesson order within a set). */
export async function newCards(db: Executor, userId: string, opts: ReviewScope & { limit: number }) {
  if (opts.limit <= 0) return [];
  let q = db
    .selectFrom('flashcards')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .leftJoin('lessons', 'lessons.id', 'flashcards.lesson_id')
    .leftJoin('notebooks', 'notebooks.id', 'flashcards.notebook_id')
    .select([...CARD_COLUMNS, ...SCHEDULE_COLUMNS, 'lessons.title as lesson_title', 'notebooks.title as notebook_title'])
    .where('flashcards.user_id', '=', userId)
    .where('flashcards.suspended', '=', false)
    .where('card_schedules.state', '=', 0);
  if (opts.pathId) q = q.where('flashcards.path_id', '=', opts.pathId);
  if (opts.notebookId) q = q.where('flashcards.notebook_id', '=', opts.notebookId);
  return q.orderBy('flashcards.created_at').orderBy('flashcards.id').limit(opts.limit).execute();
}

/** New cards the learner started since `since` (for the daily new-card limit). */
export async function newCardsStartedSince(db: Executor, userId: string, since: Date) {
  const row = await db
    .selectFrom('card_reviews')
    .select((eb) => eb.fn.count<string>('card_id').distinct().as('n'))
    .where('user_id', '=', userId)
    .where('state_before', '=', 0)
    .where('reviewed_at', '>=', since)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function reviewsSince(db: Executor, userId: string, since: Date) {
  const row = await db.selectFrom('card_reviews').select((eb) => eb.fn.countAll<string>().as('n')).where('user_id', '=', userId).where('reviewed_at', '>=', since).executeTakeFirstOrThrow();
  return Number(row.n);
}

export type ScheduleUpdate = {
  state: number;
  dueAt: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  lastReviewAt: Date;
};

/** Writes the new memory state if nobody else reviewed the card since `version` was read. */
export async function updateSchedule(db: Executor, cardId: string, version: number, s: ScheduleUpdate) {
  const row = await db
    .updateTable('card_schedules')
    .set({
      state: s.state,
      due_at: s.dueAt,
      stability: s.stability,
      difficulty: s.difficulty,
      elapsed_days: s.elapsedDays,
      scheduled_days: s.scheduledDays,
      learning_steps: s.learningSteps,
      reps: s.reps,
      lapses: s.lapses,
      last_review_at: s.lastReviewAt,
      version: version + 1,
      updated_at: new Date(),
    })
    .where('card_id', '=', cardId)
    .where('version', '=', version)
    .returning(['version'])
    .executeTakeFirst();
  return row ?? null;
}

/** Puts a card back to "new" (the learner asked to forget it). */
export async function resetSchedule(db: Executor, userId: string, cardId: string, now: Date) {
  return db
    .updateTable('card_schedules')
    .set({ state: 0, due_at: now, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, last_review_at: null, version: sql`version + 1`, updated_at: now })
    .where('card_id', '=', cardId)
    .where('user_id', '=', userId)
    .returning(['card_id'])
    .executeTakeFirst();
}

export async function insertReview(
  db: Executor,
  r: {
    userId: string;
    cardId: string;
    pathId: string | null;
    rating: number;
    stateBefore: number;
    dueBefore: Date;
    stabilityAfter: number;
    difficultyAfter: number;
    elapsedDays: number;
    scheduledDays: number;
    durationMs: number | null;
    reviewedAt: Date;
  },
) {
  return db
    .insertInto('card_reviews')
    .values({
      user_id: r.userId,
      card_id: r.cardId,
      path_id: r.pathId,
      rating: r.rating,
      state_before: r.stateBefore,
      due_before: r.dueBefore,
      stability_after: r.stabilityAfter,
      difficulty_after: r.difficultyAfter,
      elapsed_days: r.elapsedDays,
      scheduled_days: r.scheduledDays,
      duration_ms: r.durationMs,
      reviewed_at: r.reviewedAt,
    })
    .returning(['id', 'reviewed_at'])
    .executeTakeFirstOrThrow();
}

export async function cardConceptIds(db: Executor, cardId: string) {
  const rows = await db.selectFrom('flashcard_concepts').select('concept_id').where('card_id', '=', cardId).execute();
  return rows.map((r) => r.concept_id);
}

/** Whether the card was already reviewed in this window (a learning-step repeat). */
export async function reviewedSince(db: Executor, cardId: string, since: Date) {
  const row = await db.selectFrom('card_reviews').select('id').where('card_id', '=', cardId).where('reviewed_at', '>=', since).limit(1).executeTakeFirst();
  return row !== undefined;
}
