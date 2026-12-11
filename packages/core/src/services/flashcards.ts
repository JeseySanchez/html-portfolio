import { flashcardsPrompt, trimLessonForContext } from '@lumen/ai';
import {
  asSystem,
  asUser,
  flashcards,
  jobs,
  learner,
  lessons,
  research,
  type Executor,
} from '@lumen/db';
import { z } from 'zod';
import {
  AI_CARDS_PER_SET,
  cardInputSchema,
  CARDS_PER_LESSON,
  cardStateOf,
  EVIDENCE_WEIGHTS,
  MASTERY,
  MAX_AI_CARD_SETS,
  NEW_CARDS_PER_DAY,
  normalizeFlashcards,
  passageView,
  RATING_OUTCOME,
  REVIEW_BATCH,
  type CardState,
  type CardType,
  STUDY,
  withoutCitationMarkers,
} from '../domain';
import {
  previewIntervals,
  reviewSchedule,
  type ReviewRating,
  type StoredSchedule,
} from '../domain/srs';
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, modelFor } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { recomputeConcepts } from './learner';
import { recordStudy } from './study';
import { assertUuid, loadOwnedLesson } from './lessons';

export const FLASHCARDS_JOB = 'flashcards.generate';

const CARD_NOT_FOUND = 'This card no longer exists.';
const NOTEBOOK_NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
type DeckCounts = {
  total: number;
  due: number;
  newCards: number;
  suspended: number;
  nextDue: Date | null;
};
const PATH_NOT_FOUND = 'This learning path doesn’t exist or isn’t yours.';
const LESSON_MATERIAL_CHARS = 20_000;
const DAY_MS = 86_400_000;
/** A card rated again within this window counts as a learning step: a quarter of the evidence. */
const REPEAT_WINDOW_MS = MASTERY.repeatWindowHours * 3_600_000;

const uuid = z.uuid();

/** The database caps cards per learner (trigger); say so plainly. */
function mapCap(error: unknown): never {
  if (error instanceof Error && /limit reached/.test(error.message)) {
    throw new ServiceError(
      'conflict',
      'You’ve reached the limit for flashcards. Delete some old ones to add more.',
    );
  }
  throw error;
}

type CardRow = Awaited<ReturnType<typeof flashcards.listCards>>[number];

function cardView(r: CardRow | (Omit<CardRow, 'lesson_title'> & { lesson_title?: string })) {
  return {
    id: r.id,
    lessonId: r.lesson_id,
    lessonTitle: r.lesson_title ?? null,
    pathId: r.path_id,
    type: r.type as CardType,
    front: r.front,
    back: r.back,
    origin: r.origin,
    suspended: r.suspended,
    state: cardStateOf(r.state) as CardState,
    dueAt: r.due_at,
    reps: r.reps,
    lapses: r.lapses,
    createdAt: r.created_at,
  };
}
export type CardView = ReturnType<typeof cardView>;

// ---------------------------------------------------------------------------
// Cards on a lesson
// ---------------------------------------------------------------------------

/** The flashcards area of a lesson page: its cards and any set being written. */
export async function getLessonCards(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  return asUser(ctx.db, userId, async (tx) => {
    const { tree, ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const [rows, counts, job] = await Promise.all([
      flashcards.listCards(tx, userId, { lessonId }),
      flashcards.countForLesson(tx, userId, lessonId),
      jobs.latestJobForTarget(tx, userId, FLASHCARDS_JOB, lessonId),
    ]);
    const cards = rows.map(cardView);
    const jobOpen = job && (job.status === 'queued' || job.status === 'running');
    const jobFailed =
      job &&
      job.status === 'failed' &&
      !rows.some((r) => r.origin === 'ai' && r.created_at > job.created_at);
    return {
      lessonId,
      pathId: tree.id,
      cards,
      job: jobOpen || jobFailed ? job : null,
      hasMaterial: ordered[index]!.current_version_id !== null,
      canGenerate:
        counts.aiSets < MAX_AI_CARD_SETS && counts.cards + AI_CARDS_PER_SET <= CARDS_PER_LESSON,
      canAdd: counts.cards < CARDS_PER_LESSON,
      aiAvailable: ctx.createTextModel !== null,
    };
  });
}
export type LessonCardsView = Awaited<ReturnType<typeof getLessonCards>>;

export async function createCard(
  ctx: ServiceContext,
  userId: string,
  lessonId: string,
  raw: unknown,
) {
  assertUuid(lessonId);
  const parsed = cardInputSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  return asUser(ctx.db, userId, async (tx) => {
    const { tree } = await loadOwnedLesson(tx, userId, lessonId);
    if ((await flashcards.countForLesson(tx, userId, lessonId)).cards >= CARDS_PER_LESSON) {
      throw new ServiceError(
        'conflict',
        `A lesson can have up to ${CARDS_PER_LESSON} cards. Delete some first.`,
      );
    }
    return flashcards
      .createCard(tx, { userId, lessonId, pathId: tree.id, ...parsed.data })
      .catch(mapCap);
  });
}

const suspendSchema = z.object({ suspended: z.boolean() }).strict();

/** Edits a card's text, or suspends/unsuspends it. Editing keeps its schedule. */
export async function updateCard(
  ctx: ServiceContext,
  userId: string,
  cardId: string,
  raw: unknown,
) {
  assertUuid(cardId);
  const suspend = suspendSchema.safeParse(raw);
  let patch: { front?: string; back?: string; suspended?: boolean };
  if (suspend.success) patch = suspend.data;
  else {
    const parsed = cardInputSchema.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error.issues);
    patch = { front: parsed.data.front, back: parsed.data.back };
  }
  return asUser(ctx.db, userId, async (tx) => {
    const existing = await flashcards.getCard(tx, userId, cardId);
    if (!existing) throw new ServiceError('not_found', CARD_NOT_FOUND);
    if (patch.front !== undefined) {
      // The type is fixed at creation; re-validate the text against it.
      const check = cardInputSchema.safeParse({
        type: existing.type,
        front: patch.front,
        back: patch.back,
      });
      if (!check.success) throw validationError(check.error.issues);
    }
    const row = await flashcards.updateCard(tx, userId, cardId, patch);
    if (!row) throw new ServiceError('not_found', CARD_NOT_FOUND);
    return row;
  });
}

export async function deleteCard(ctx: ServiceContext, userId: string, cardId: string) {
  assertUuid(cardId);
  const row = await asUser(ctx.db, userId, (tx) => flashcards.deleteCard(tx, userId, cardId));
  if (!row) throw new ServiceError('not_found', CARD_NOT_FOUND);
  return row;
}

// ---------------------------------------------------------------------------
// AI-written cards
// ---------------------------------------------------------------------------

/** Starts writing a set of cards from a lesson. Idempotent while a set is being written. */
export async function requestFlashcards(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  const { latest, counts, hasMaterial } = await asUser(ctx.db, userId, async (tx) => {
    const { ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    return {
      latest: await jobs.latestJobForTarget(tx, userId, FLASHCARDS_JOB, lessonId),
      counts: await flashcards.countForLesson(tx, userId, lessonId),
      hasMaterial: ordered[index]!.current_version_id !== null,
    };
  });
  if (latest && (latest.status === 'queued' || latest.status === 'running'))
    return { jobId: latest.id, created: false };
  if (!hasMaterial)
    throw new ServiceError('conflict', 'Open the lesson first: the cards are written from it.');
  if (counts.aiSets >= MAX_AI_CARD_SETS)
    throw new ServiceError(
      'conflict',
      `You already have ${MAX_AI_CARD_SETS} sets of cards for this lesson. Add your own cards instead.`,
    );
  if (counts.cards + AI_CARDS_PER_SET > CARDS_PER_LESSON)
    throw new ServiceError(
      'conflict',
      'This lesson has as many cards as it can hold. Delete some first.',
    );

  await assertAiAllowed(
    ctx,
    userId,
    'ai_flashcards',
    'You have made many flashcard sets recently. Please try again later today.',
  );
  const { id, created } = await asSystem(ctx.db, (tx) =>
    jobs.enqueueJob(tx, {
      userId,
      kind: FLASHCARDS_JOB,
      payload: { lessonId },
      idempotencyKey: `flashcards:${lessonId}:${latest?.id ?? 'first'}`,
      maxAttempts: 3,
      targetId: lessonId,
    }),
  );
  return { jobId: id, created };
}

const jobPayloadSchema = z.object({ lessonId: z.uuid() });

/** Worker handler: writes, validates and saves a set of cards for one lesson. */
export const generateFlashcardsJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id)
    throw new JobError('This request is invalid.', false, 'bad flashcards job payload');
  const userId = job.user_id;
  const { lessonId } = parsed.data;

  const loaded = await asSystem(ctx.db, async (tx) => {
    const owned = await loadOwnedLesson(tx, userId, lessonId).catch((error) => {
      if (error instanceof ServiceError)
        throw new JobError('This lesson is no longer available.', false, error.message);
      throw error;
    });
    const entry = owned.ordered[owned.index]!;
    const version = entry.current_version_id
      ? await lessons.getVersion(tx, entry.current_version_id)
      : undefined;
    const existing = await flashcards.lessonFronts(tx, userId, lessonId, 60);
    return {
      tree: owned.tree,
      entry,
      markdown: version?.status === 'ready' ? withoutCitationMarkers(version.content_md) : null,
      existing,
    };
  });
  if (!loaded.markdown)
    throw new JobError(
      'Open the lesson first: the cards are written from it.',
      false,
      'lesson not written',
    );
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });

  const concepts = new Map<string, { id: string; name: string }>();
  for (const o of loaded.entry.objectives)
    for (const c of o.concepts) concepts.set(c.slug, { id: c.id, name: c.name });

  await progress(10, 'Writing cards');
  const { data, record } = await modelFor(ctx, userId).generateStructured({
    feature: flashcardsPrompt.feature,
    promptId: flashcardsPrompt.id,
    promptVersion: flashcardsPrompt.version,
    schema: flashcardsPrompt.schema,
    payload: flashcardsPrompt.build({
      pathTitle: loaded.tree.title,
      lessonTitle: loaded.entry.title,
      levelFrom: loaded.tree.level_from,
      levelTo: loaded.tree.level_to,
      objectives: loaded.entry.objectives.map((o) => o.statement),
      concepts: [...concepts].map(([key, c]) => ({ key, name: c.name })),
      material: trimLessonForContext(loaded.markdown, LESSON_MATERIAL_CHARS),
      cardCount: AI_CARDS_PER_SET,
      avoidFronts: loaded.existing.map((f) => f.slice(0, 200)),
    }),
  });
  const result = normalizeFlashcards(data, {
    conceptKeys: [...concepts.keys()],
    existingFronts: loaded.existing,
    minCards: Math.ceil(AI_CARDS_PER_SET / 2),
  });
  if (!result.ok) {
    throw new JobError(
      'We couldn’t write a good set of cards this time. Please try again.',
      true,
      `flashcards invalid: ${result.problems.join(' | ')}`,
    );
  }

  await progress(90, 'Saving');
  if (await cancelled()) return { cancelled: true };
  const ids = await asSystem(ctx.db, (tx) =>
    flashcards
      .insertAiCards(tx, {
        userId,
        lessonId,
        pathId: loaded.tree.id,
        jobId: job.id,
        cards: result.cards
          .slice(0, AI_CARDS_PER_SET)
          .map((c) => ({
            type: c.type,
            front: c.front,
            back: c.back,
            conceptIds: c.conceptKeys.map((k) => concepts.get(k)!.id),
          })),
      })
      .catch(mapCap),
  );
  return { cardCount: ids.length, dropped: result.problems.length, model: record.model };
};

// ---------------------------------------------------------------------------
// Decks (MVP: one per path)
// ---------------------------------------------------------------------------

/** The flashcards page: every path with cards, what is due, and today's new-card allowance. */
export async function getDecks(ctx: ServiceContext, userId: string) {
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    const [decks, notebookDecks, startedToday, reviewedToday] = await Promise.all([
      flashcards.deckCounts(tx, userId, now),
      flashcards.notebookDeckCounts(tx, userId, now),
      flashcards.newCardsStartedSince(tx, userId, new Date(now.getTime() - DAY_MS)),
      flashcards.reviewsSince(tx, userId, new Date(now.getTime() - DAY_MS)),
    ]);
    const newAllowance = Math.max(0, NEW_CARDS_PER_DAY - startedToday);
    const all: DeckCounts[] = [...decks, ...notebookDecks];
    return {
      decks,
      notebookDecks,
      totals: {
        cards: all.reduce((n, d) => n + d.total, 0),
        due: all.reduce((n, d) => n + d.due, 0),
        newAvailable: Math.min(
          newAllowance,
          all.reduce((n, d) => n + d.newCards, 0),
        ),
      },
      newAllowance,
      reviewedToday,
    };
  });
}
export type DecksView = Awaited<ReturnType<typeof getDecks>>;

/** One deck: all of a path's cards, for browsing and editing. */
export async function getDeck(ctx: ServiceContext, userId: string, pathId: string) {
  if (!uuid.safeParse(pathId).success) throw new ServiceError('not_found', PATH_NOT_FOUND);
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    const path = await tx
      .selectFrom('learning_paths')
      .select(['id', 'title', 'owner_id'])
      .where('id', '=', pathId)
      .executeTakeFirst();
    if (!path || path.owner_id !== userId) throw new ServiceError('not_found', PATH_NOT_FOUND);
    const [rows, counts] = await Promise.all([
      flashcards.listCards(tx, userId, { pathId }),
      flashcards.deckCounts(tx, userId, now),
    ]);
    const c = counts.find((d) => d.pathId === pathId);
    return {
      path: { id: path.id, title: path.title },
      cards: rows.map(cardView),
      counts: {
        total: c?.total ?? 0,
        due: c?.due ?? 0,
        newCards: c?.newCards ?? 0,
        suspended: c?.suspended ?? 0,
      },
    };
  });
}
export type DeckView = Awaited<ReturnType<typeof getDeck>>;

// ---------------------------------------------------------------------------
// Reviewing
// ---------------------------------------------------------------------------

type ScheduledRow = Awaited<ReturnType<typeof flashcards.dueCards>>[number];

function reviewCardView(
  r: Omit<ScheduledRow, 'lesson_title' | 'notebook_title'> & {
    lesson_title?: string | null;
    notebook_title?: string | null;
  },
  now: Date,
) {
  const intervals = previewIntervals(r as StoredSchedule, now);
  return {
    id: r.id,
    version: r.version,
    type: r.type as CardType,
    front: r.front,
    back: r.back,
    lessonId: r.lesson_id,
    lessonTitle: r.lesson_title ?? null,
    pathId: r.path_id,
    notebookId: r.notebook_id,
    notebookTitle: r.notebook_title ?? null,
    passage: passageView(r),
    state: cardStateOf(r.state) as CardState,
    dueAt: r.due_at,
    intervals: {
      1: intervals[1].label,
      2: intervals[2].label,
      3: intervals[3].label,
      4: intervals[4].label,
    },
  };
}
export type ReviewCardView = ReturnType<typeof reviewCardView>;

/**
 * A batch of cards to review now: everything due (most overdue first), then new cards up to today's
 * allowance. Optionally limited to one path or one notebook (cards from sources, R4b).
 */
export async function getReviewSession(
  ctx: ServiceContext,
  userId: string,
  opts: { pathId?: string; notebookId?: string } = {},
) {
  const pathId = opts.pathId && uuid.safeParse(opts.pathId).success ? opts.pathId : undefined;
  if (opts.pathId && !pathId) throw new ServiceError('not_found', PATH_NOT_FOUND);
  const notebookId =
    !pathId && opts.notebookId && uuid.safeParse(opts.notebookId).success
      ? opts.notebookId
      : undefined;
  if (!pathId && opts.notebookId && !notebookId)
    throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    let pathTitle: string | null = null;
    let notebookTitle: string | null = null;
    if (pathId) {
      const path = await tx
        .selectFrom('learning_paths')
        .select(['title', 'owner_id'])
        .where('id', '=', pathId)
        .executeTakeFirst();
      if (!path || path.owner_id !== userId) throw new ServiceError('not_found', PATH_NOT_FOUND);
      pathTitle = path.title;
    }
    if (notebookId) {
      const notebook = await research.getNotebook(tx, userId, notebookId);
      if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
      notebookTitle = notebook.title;
    }
    const [due, startedToday, pathCounts, notebookCounts] = await Promise.all([
      flashcards.dueCards(tx, userId, { now, pathId, notebookId, limit: REVIEW_BATCH }),
      flashcards.newCardsStartedSince(tx, userId, new Date(now.getTime() - DAY_MS)),
      flashcards.deckCounts(tx, userId, now),
      flashcards.notebookDeckCounts(tx, userId, now),
    ]);
    const allowance = Math.max(0, NEW_CARDS_PER_DAY - startedToday);
    const fresh = await flashcards.newCards(tx, userId, {
      pathId,
      notebookId,
      limit: Math.min(allowance, REVIEW_BATCH - due.length),
    });
    const scoped: DeckCounts[] = pathId
      ? pathCounts.filter((d) => d.pathId === pathId)
      : notebookId
        ? notebookCounts.filter((d) => d.notebookId === notebookId)
        : [...pathCounts, ...notebookCounts];
    const nextDue =
      scoped
        .map((d) => d.nextDue)
        .filter((d): d is Date => d !== null && d > now)
        .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    return {
      path: pathId ? { id: pathId, title: pathTitle! } : null,
      notebook: notebookId ? { id: notebookId, title: notebookTitle! } : null,
      cards: [...due, ...fresh].map((r) => reviewCardView(r, now)),
      remaining: {
        due: scoped.reduce((n, d) => n + d.due, 0),
        newCards: Math.min(
          allowance,
          scoped.reduce((n, d) => n + d.newCards, 0),
        ),
      },
      totalCards: scoped.reduce((n, d) => n + d.total - d.suspended, 0),
      nextDue,
      newAllowance: allowance,
    };
  });
}
export type ReviewSessionView = Awaited<ReturnType<typeof getReviewSession>>;

const reviewInputSchema = z.object({
  cardId: z.uuid(),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  version: z.number().int().min(0),
  durationMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
});

/**
 * Records one review: the scheduler sets the next due date, the review is logged, and for cards that
 * practise concepts the result becomes retrieval evidence for the learner model. Returns the card
 * again if it is due back within the session (a learning step), so the browser can re-queue it.
 */
export async function reviewCard(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = reviewInputSchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('not_found', CARD_NOT_FOUND);
  const { cardId, rating, version, durationMs } = parsed.data;
  const now = ctx.now();

  return asSystem(ctx.db, async (tx) => {
    const card = await flashcards.getCard(tx, userId, cardId);
    if (!card) throw new ServiceError('not_found', CARD_NOT_FOUND);
    if (card.suspended) throw new ServiceError('conflict', 'This card is suspended.');
    if (card.version !== version)
      throw new ServiceError('conflict', 'This card was just reviewed somewhere else.');

    const next = reviewSchedule(card as StoredSchedule, rating as ReviewRating, now);
    const repeated = await flashcards.reviewedSince(
      tx,
      cardId,
      new Date(now.getTime() - REPEAT_WINDOW_MS),
    );
    const saved = await flashcards.updateSchedule(tx, cardId, version, next);
    if (!saved) throw new ServiceError('conflict', 'This card was just reviewed somewhere else.');
    const review = await flashcards.insertReview(tx, {
      userId,
      cardId,
      pathId: card.path_id,
      rating,
      stateBefore: card.state,
      dueBefore: card.due_at,
      stabilityAfter: next.stability,
      difficultyAfter: next.difficulty,
      elapsedDays: next.elapsedDays,
      scheduledDays: next.scheduledDays,
      durationMs: durationMs ?? null,
      reviewedAt: now,
    });
    // Cards from sources practise no course concepts (R4b): they never move the learner model.
    if (card.path_id)
      await recordReviewEvidence(tx, {
        userId,
        cardId,
        reviewId: review.id,
        rating,
        repeated,
        pathId: card.path_id,
        now,
      });
    await recordStudy(tx, userId, now, {
      reviews: 1,
      reviewSeconds: Math.min(STUDY.maxReviewSeconds, (durationMs ?? 0) / 1000),
    });

    const again = next.dueAt.getTime() - now.getTime() <= 30 * 60_000;
    let requeue: ReviewCardView | null = null;
    if (again) {
      const fresh = await flashcards.getCard(tx, userId, cardId);
      if (fresh) requeue = reviewCardView(fresh, now);
    }
    return { cardId, dueAt: next.dueAt, state: cardStateOf(next.state), requeue };
  });
}

/** Retrieval evidence from one review, for each concept the card practises (AI cards only). */
async function recordReviewEvidence(
  tx: Executor,
  input: {
    userId: string;
    cardId: string;
    reviewId: string;
    rating: ReviewRating;
    repeated: boolean;
    pathId: string;
    now: Date;
  },
) {
  const conceptIds = await flashcards.cardConceptIds(tx, input.cardId);
  if (conceptIds.length === 0) return;
  const weight =
    Math.round(EVIDENCE_WEIGHTS.retrieval * (input.repeated ? MASTERY.repeatFactor : 1) * 1000) /
    1000;
  await learner.insertEvidence(
    tx,
    conceptIds.map((conceptId) => ({
      userId: input.userId,
      conceptId,
      type: 'retrieval' as const,
      outcome: RATING_OUTCOME[input.rating],
      weight,
      sourceType: 'card_review' as const,
      sourceId: input.reviewId,
      pathId: input.pathId,
      occurredAt: input.now,
    })),
  );
  await recomputeConcepts(tx, input.userId, conceptIds, input.now);
}
