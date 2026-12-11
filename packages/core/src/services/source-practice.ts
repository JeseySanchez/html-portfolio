import { sourceCardsPrompt, sourceQuizPrompt, sourceQuizRepairTurn, type SourceCardsOutput, type SourceQuizOutput } from '@lumen/ai';
import { assessments, asSystem, asUser, flashcards, jobs, research, studyMaterials, type Executor } from '@lumen/db';
import { z } from 'zod';
import { cardStateOf, type CardState, type CardType } from '../domain/flashcards';
import type { QuestionPrompt } from '../domain/assessments';
import { MATERIALS, defaultSelection, readingEstimate } from '../domain/study-materials';
import {
  normalizeSourceCards,
  normalizeSourceQuiz,
  passageView,
  practiceAbout,
  PRACTICE,
  type PassageView,
  type PracticeKind,
  type PracticePassage,
} from '../domain/source-practice';
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, modelFor } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid } from './lessons';
import type { MaterialSourceOption } from './study-materials';

/**
 * Flashcards and quizzes written from a notebook's sources (R4b, D-038). They reuse the course
 * tables: source cards join the learner's one FSRS review queue, source quizzes use the quiz player
 * and grader. The chosen sources are read whole (the study-material cap), every card and question
 * names the passage it comes from, and items whose quote isn't in that passage are dropped.
 */

export const SOURCE_CARDS_JOB = 'source_cards.generate';
export const SOURCE_QUIZ_JOB = 'source_quiz.generate';
const JOB_OF: Record<PracticeKind, string> = { cards: SOURCE_CARDS_JOB, quiz: SOURCE_QUIZ_JOB };
const NOTEBOOK_NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
const SOURCES_NOT_READY = 'Choose sources from this notebook that have finished processing.';
const DAY_MS = 86_400_000;

const requestSchema = z.object({
  kind: z.enum(['cards', 'quiz'], 'Choose cards or a quiz.'),
  sourceIds: z.array(z.uuid()).min(1, 'Choose at least one source.').max(50),
  focus: z
    .string()
    .transform((v) => v.replace(/\s+/g, ' ').trim())
    .pipe(z.string().max(PRACTICE.focusMaxChars, `Keep the focus under ${PRACTICE.focusMaxChars} characters.`))
    .nullish()
    .transform((v) => v || null),
});

const jobPayloadSchema = z.object({
  notebookId: z.uuid(),
  sourceIds: z.array(z.uuid()).min(1).max(50),
  focus: z.string().max(PRACTICE.focusMaxChars).nullable(),
});

const available = (ctx: ServiceContext) => ctx.createTextModel !== null;

type JobRow = NonNullable<Awaited<ReturnType<typeof jobs.latestJobForTarget>>>;

export interface PracticeJobView {
  id: string;
  status: JobRow['status'];
  progress: number;
  stage: string | null;
  errorMessage: string | null;
}

/** The latest job of a kind if it is still running, or failed after the newest set was saved. */
function visibleJob(job: JobRow | undefined, newestSet: Date | null): PracticeJobView | null {
  if (!job) return null;
  const active = job.status === 'queued' || job.status === 'running';
  const failedSinceLastSet = job.status === 'failed' && (newestSet === null || newestSet < job.created_at);
  if (!active && !failedSinceLastSet) return null;
  return { id: job.id, status: job.status, progress: job.progress, stage: job.stage, errorMessage: job.error_message };
}

export interface SourceCardView {
  id: string;
  type: CardType;
  front: string;
  back: string;
  origin: 'ai' | 'manual';
  suspended: boolean;
  state: CardState;
  dueAt: Date;
  createdAt: Date;
  passage: PassageView | null;
}

type CardRow = Awaited<ReturnType<typeof flashcards.listCards>>[number];
function sourceCardView(r: CardRow): SourceCardView {
  return {
    id: r.id,
    type: r.type as CardType,
    front: r.front,
    back: r.back,
    origin: r.origin,
    suspended: r.suspended,
    state: cardStateOf(r.state),
    dueAt: r.due_at,
    createdAt: r.created_at,
    passage: passageView(r),
  };
}

export interface SourceQuizRowView {
  id: string;
  title: string;
  questionCount: number;
  createdAt: Date;
  attempts: number;
  bestScore: number | null;
  inProgress: boolean;
}

/** Ready sources of a notebook with their length, for choosing what a set reads. */
async function sourceOptions(tx: Executor, userId: string, notebookId: string): Promise<MaterialSourceOption[]> {
  const [sources, lengths] = await Promise.all([research.listSources(tx, userId, notebookId), studyMaterials.sourceTextLengths(tx, notebookId)]);
  return sources
    .filter((s) => s.status === 'ready' && lengths.has(s.id))
    .map((s) => {
      const chars = lengths.get(s.id)!;
      return { id: s.id, title: s.title, chars, pages: Math.max(1, Math.round(chars / MATERIALS.charsPerPage)) };
    });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** The practice page of a notebook: its cards and quizzes, what is being written, and what a new set could read. */
export async function getPracticePanel(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const [options, cardRows, cardCounts, quizRows, cardJob, quizJob, startedToday] = await Promise.all([
      sourceOptions(tx, userId, notebookId),
      flashcards.listCards(tx, userId, { notebookId }),
      flashcards.countForNotebook(tx, userId, notebookId),
      assessments.listFor(tx, userId, { notebookId }),
      jobs.latestJobForTarget(tx, userId, SOURCE_CARDS_JOB, notebookId),
      jobs.latestJobForTarget(tx, userId, SOURCE_QUIZ_JOB, notebookId),
      flashcards.newCardsStartedSince(tx, userId, new Date(now.getTime() - DAY_MS)),
    ]);
    const attempts = await assessments.listAttempts(
      tx,
      userId,
      quizRows.map((q) => q.id),
    );
    const cards = cardRows.map(sourceCardView);
    const active = cards.filter((c) => !c.suspended);
    const quizzes: SourceQuizRowView[] = quizRows.map((q) => {
      const mine = attempts.filter((a) => a.assessment_id === q.id);
      const completed = mine.filter((a) => a.status === 'completed');
      return {
        id: q.id,
        title: q.title,
        questionCount: q.question_count,
        createdAt: q.created_at,
        attempts: completed.length,
        bestScore: completed.length > 0 ? Math.max(...completed.map((a) => Number(a.score ?? 0))) : null,
        inProgress: mine.some((a) => a.status === 'in_progress'),
      };
    });
    const newestCard = cardRows.reduce<Date | null>((d, c) => (d === null || c.created_at > d ? c.created_at : d), null);
    return {
      notebook: { id: notebook.id, title: notebook.title },
      available: available(ctx),
      sources: options,
      defaultSourceIds: defaultSelection(options),
      cap: { chars: MATERIALS.inputCharsCap, pages: Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage) },
      cards,
      cardCounts: {
        total: cards.length,
        due: active.filter((c) => c.state !== 'new' && c.dueAt <= now).length,
        newCards: active.filter((c) => c.state === 'new').length,
        suspended: cards.length - active.length,
      },
      newAllowanceUsed: startedToday,
      canMakeCards: cardCounts.aiSets < PRACTICE.maxCardSets,
      quizzes,
      canMakeQuiz: quizRows.length < PRACTICE.maxQuizzes,
      jobs: { cards: visibleJob(cardJob, newestCard), quiz: visibleJob(quizJob, quizRows[0]?.created_at ?? null) },
      limits: { cardsPerSet: PRACTICE.cardsPerSet, quizQuestions: PRACTICE.quizQuestions, maxCardSets: PRACTICE.maxCardSets, maxQuizzes: PRACTICE.maxQuizzes },
    };
  });
}
export type PracticePanelView = Awaited<ReturnType<typeof getPracticePanel>>;

// ---------------------------------------------------------------------------
// Requesting a set
// ---------------------------------------------------------------------------

/** Validates the request and queues the job that writes a card set or a quiz. Idempotent while one is being written. */
export async function requestPractice(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const { kind, focus } = parsed.data;
  const sourceIds = [...new Set(parsed.data.sourceIds)];
  const jobKind = JOB_OF[kind];

  const plan = await asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const options = await sourceOptions(tx, userId, notebookId);
    const chosen = sourceIds.map((id) => options.find((o) => o.id === id));
    if (chosen.some((o) => !o)) throw new ServiceError('validation', SOURCES_NOT_READY, { sourceIds: [SOURCES_NOT_READY] });
    const estimate = readingEstimate(chosen.map((o) => ({ id: o!.id, chars: o!.chars })));
    if (!estimate.fits) {
      const msg = `These sources are about ${estimate.pages} pages; one set can read about ${Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage)}. Choose fewer.`;
      throw new ServiceError('validation', msg, { sourceIds: [msg] });
    }
    const [latest, cardCounts, quizzes] = await Promise.all([
      jobs.latestJobForTarget(tx, userId, jobKind, notebookId),
      flashcards.countForNotebook(tx, userId, notebookId),
      assessments.listFor(tx, userId, { notebookId }),
    ]);
    return { latest, cardSets: cardCounts.aiSets, quizCount: quizzes.length };
  });
  if (plan.latest && (plan.latest.status === 'queued' || plan.latest.status === 'running')) return { jobId: plan.latest.id, created: false };
  if (kind === 'cards' && plan.cardSets >= PRACTICE.maxCardSets) {
    throw new ServiceError('conflict', `This notebook has ${PRACTICE.maxCardSets} sets of cards, the most it keeps. Delete cards you don’t need, or review the ones you have.`);
  }
  if (kind === 'quiz' && plan.quizCount >= PRACTICE.maxQuizzes) {
    throw new ServiceError('conflict', `This notebook has ${PRACTICE.maxQuizzes} quizzes, the most it keeps. Retake one of them instead.`);
  }
  if (!available(ctx)) throw new ServiceError('ai_unavailable', 'Making cards and quizzes isn’t available right now.');
  await assertAiAllowed(ctx, userId, 'source_practice', 'You’ve made a lot of cards and quizzes today. Try again tomorrow.');

  const { id, created } = await asSystem(ctx.db, (tx) =>
    jobs.enqueueJob(tx, {
      userId,
      kind: jobKind,
      payload: { notebookId, sourceIds, focus },
      idempotencyKey: `${jobKind}:${notebookId}:${plan.latest?.id ?? 'first'}`,
      maxAttempts: 2,
      targetId: notebookId,
    }),
  );
  return { jobId: id, created };
}

// ---------------------------------------------------------------------------
// The jobs
// ---------------------------------------------------------------------------

/** Loads the notebook and the chosen sources as numbered passages; checks size and budget. */
async function loadPassages(ctx: ServiceContext, userId: string, payload: unknown, kind: PracticeKind) {
  const parsed = jobPayloadSchema.safeParse(payload);
  if (!parsed.success) throw new JobError('This request is invalid.', false, `bad ${kind} job payload`);
  const { notebookId, sourceIds, focus } = parsed.data;
  const loaded = await asSystem(ctx.db, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new JobError('This notebook was deleted.', false);
    const segments = await studyMaterials.sourceSegments(tx, sourceIds);
    const avoid =
      kind === 'cards'
        ? await flashcards.notebookFronts(tx, userId, notebookId, PRACTICE.avoidItems)
        : (
            await Promise.all(
              (await assessments.listFor(tx, userId, { notebookId })).slice(0, 3).map(async (a) => (await assessments.listQuestions(tx, a.id)).map((q) => (q.prompt as QuestionPrompt).stem)),
            )
          ).flat();
    return { notebook, segments, avoid };
  });
  if (loaded.segments.length === 0) throw new JobError('None of the chosen sources is available any more.', false);
  const chars = loaded.segments.reduce((sum, s) => sum + s.text.length, 0);
  if (chars > MATERIALS.inputCharsCap * 1.05) throw new JobError('These sources have grown too long for one set. Choose fewer.', false, `input ${chars} chars`);
  if (!ctx.createTextModel) throw new JobError('Cards and quizzes can’t be made right now.', true, 'AI not configured');
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });
  const passages: PracticePassage[] = loaded.segments.map((s, i) => ({
    n: i + 1,
    chunkId: s.chunk_id,
    sourceId: s.source_id,
    sourceTitle: s.source_title,
    pageStart: s.page_start,
    pageEnd: s.page_end,
    charStart: s.char_start,
    text: s.text,
  }));
  const titles = [...new Set(passages.map((p) => p.sourceTitle))];
  return { notebookId, notebookTitle: loaded.notebook.title, focus, passages, titles, avoid: loaded.avoid.map((a) => a.slice(0, 200)).slice(0, PRACTICE.avoidItems) };
}

function promptInput(l: Awaited<ReturnType<typeof loadPassages>>, count: number) {
  return { notebookTitle: l.notebookTitle, passages: l.passages, count, focus: l.focus, avoid: l.avoid };
}

/** Worker handler: writes a set of cards from the chosen sources; keeps the cards whose quote checks out. */
export const generateSourceCardsJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  if (!job.user_id) throw new JobError('This request is invalid.', false, 'no user');
  const userId = job.user_id;
  const l = await loadPassages(ctx, userId, job.payload, 'cards');

  await progress(10, 'Reading your sources');
  const { data, record } = await modelFor(ctx, userId).generateStructured({
    feature: sourceCardsPrompt.feature,
    promptId: sourceCardsPrompt.id,
    promptVersion: sourceCardsPrompt.version,
    schema: sourceCardsPrompt.schema,
    payload: sourceCardsPrompt.build(promptInput(l, PRACTICE.cardsPerSet)),
  });
  const result = normalizeSourceCards(data as SourceCardsOutput, { passages: l.passages, existingFronts: l.avoid });
  if (!result.ok) {
    throw new JobError('We couldn’t write a good set of cards from these sources this time. Please try again.', true, `source cards: ${result.cards.length} good; ${result.problems.join(' | ')}`);
  }

  await progress(90, 'Saving');
  if (await cancelled()) return { cancelled: true };
  const ids = await asSystem(ctx.db, (tx) =>
    flashcards.insertSourceCards(tx, { userId, notebookId: l.notebookId, jobId: job.id, cards: result.cards }).catch((error: unknown) => {
      if (error instanceof Error && /limit reached/.test(error.message)) throw new JobError('You’ve reached the limit for flashcards. Delete some old ones to add more.', false);
      throw error;
    }),
  );
  return { cardCount: ids.length, dropped: result.problems.length, model: record.model };
};

/** Worker handler: writes a quiz from the chosen sources, with one repair round. */
export const generateSourceQuizJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  if (!job.user_id) throw new JobError('This request is invalid.', false, 'no user');
  const userId = job.user_id;
  const l = await loadPassages(ctx, userId, job.payload, 'quiz');
  const request = { feature: sourceQuizPrompt.feature, promptId: sourceQuizPrompt.id, promptVersion: sourceQuizPrompt.version, schema: sourceQuizPrompt.schema };
  const payload = sourceQuizPrompt.build(promptInput(l, PRACTICE.quizQuestions));
  const opts = { passages: l.passages, avoidStems: l.avoid };

  await progress(10, 'Reading your sources');
  const model = modelFor(ctx, userId);
  let { data, record } = await model.generateStructured({ ...request, payload });
  let result = normalizeSourceQuiz(data as SourceQuizOutput, opts);
  if (result.problems.length > 0) {
    await progress(60, 'Checking the questions');
    ({ data, record } = await model.generateStructured({
      ...request,
      payload: { ...payload, messages: [...payload.messages, { role: 'assistant', content: JSON.stringify(data) }, { role: 'user', content: sourceQuizRepairTurn(result.problems) }] },
    }));
    result = normalizeSourceQuiz(data as SourceQuizOutput, opts);
  }
  if (result.questions.length < PRACTICE.minQuestions) {
    throw new JobError('We couldn’t write a good quiz from these sources this time. Please try again.', true, `source quiz: ${result.questions.length} good; ${result.problems.join(' | ')}`);
  }

  await progress(90, 'Saving');
  if (await cancelled()) return { cancelled: true };
  const assessmentId = await asSystem(ctx.db, (tx) =>
    assessments.insertAssessment(tx, {
      ownerId: userId,
      pathId: null,
      moduleId: null,
      lessonId: null,
      notebookId: l.notebookId,
      kind: 'source_quiz',
      title: result.title === 'Check your understanding' ? `Check your understanding: ${practiceAbout(l.notebookTitle, l.titles)}`.slice(0, 200) : result.title,
      jobId: job.id,
      promptId: sourceQuizPrompt.id,
      promptVersion: sourceQuizPrompt.version,
      model: record.model,
      questions: result.questions.slice(0, PRACTICE.quizQuestions).map((q) => ({
        type: q.type,
        prompt: q.prompt,
        answerKey: q.answerKey,
        explanation: q.explanation,
        difficulty: q.difficulty,
        conceptIds: [],
        passage: q.passage,
      })),
    }),
  );
  return { assessmentId, dropped: result.problems.length };
};
