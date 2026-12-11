import { AiError, buildSourceLessonRequest, lessonPrompt, sourceLessonPrompt, targetWords, type AiObserver, type AiRequestRecord, type CitableResult } from '@lumen/ai';
import { asSystem, asUser, curriculum, jobs, lessons, profiles, research, studyMaterials } from '@lumen/db';
import { z } from 'zod';
import {
  cleanLessonMarkdown,
  countWords,
  lessonActivitySchema,
  lessonAdjustmentSchema,
  lessonLiveState,
  MAX_LESSON_VERSIONS,
  nextLessonId,
  orderLessons,
  readingPreferencesSchema,
  writingProgress,
  type LessonAdjustment,
} from '../domain';
import { assembleAnswer, citableBlocks, passageTitle, type SentPassage } from '../domain/research-answers';
import { JobError, type JobHandler } from '../jobs/runner';
import type { CitationView } from './research-answers';
import { assertAiAllowed, assertWithinBudget, ledgerObserver } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { recordStudy } from './study';

export const LESSON_JOB = 'lesson.generate';

type PathTree = curriculum.PathTree;
type OrderedLesson = ReturnType<typeof orderLessons<PathTree['modules'][number]>>[number];

const NOT_FOUND = 'Lesson not found';
const jobPayloadSchema = z.object({ lessonId: z.uuid(), adjustment: lessonAdjustmentSchema.nullable(), prewrite: z.boolean().optional() });

/** Seconds of reading, in one beat, after which the next lesson is written ahead (D-039). */
export const PREWRITE_AFTER_SECONDS = 20;

// ---------------------------------------------------------------------------
// Loading a lesson
// ---------------------------------------------------------------------------

/** The lesson's path, checked: the learner owns it and has started it. */
export async function loadOwnedLesson(db: Parameters<typeof curriculum.getPathTree>[0], userId: string, lessonId: string) {
  const ref = await curriculum.getLessonRef(db, lessonId);
  if (!ref) throw new ServiceError('not_found', NOT_FOUND);
  const tree = await curriculum.getPathTree(db, ref.path_id);
  if (!tree || tree.owner_id !== userId) throw new ServiceError('not_found', NOT_FOUND);
  if (tree.status === 'draft') throw new ServiceError('conflict', 'Start this learning path to open its lessons.');
  const ordered = orderLessons(tree.modules);
  const index = ordered.findIndex((l) => l.id === lessonId);
  if (index < 0) throw new ServiceError('not_found', NOT_FOUND);
  return { tree, ordered, index };
}

export function assertUuid(id: string) {
  if (!z.uuid().safeParse(id).success) throw new ServiceError('not_found', NOT_FOUND);
}

/** Everything the lesson page needs. Has no side effects (generation starts from the page, not on load). */
export async function getLesson(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  return asUser(ctx.db, userId, async (tx) => {
    const { tree, ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const entry = ordered[index]!;
    const [current, job, progress, pathProgress, prefs, versionCount] = await Promise.all([
      entry.current_version_id ? lessons.getVersion(tx, entry.current_version_id) : undefined,
      jobs.latestJobForTarget(tx, userId, LESSON_JOB, lessonId),
      lessons.getProgress(tx, userId, lessonId),
      lessons.listPathProgress(tx, userId, tree.id),
      profiles.getPreferences(tx, userId),
      lessons.countVersions(tx, lessonId),
    ]);
    const jobVersion = job ? await lessons.versionForJob(tx, job.id) : undefined;
    const citations = current?.status === 'ready' ? await lessons.listVersionCitations(tx, current.id) : [];
    const completed = new Set(pathProgress.filter((p) => p.status === 'completed').map((p) => p.lesson_id));
    const strip = (l: (typeof ordered)[number] | undefined) => (l ? { id: l.id, title: l.title } : null);
    return {
      path: { id: tree.id, title: tree.title, status: tree.status, subjectName: tree.subject_name },
      /** The notebook a course from sources was made from (null for other paths, or once it is deleted). */
      notebook: tree.notebook_id ? { id: tree.notebook_id, title: tree.notebook_title ?? 'Notebook' } : null,
      citations: citations.map(
        (c): CitationView => ({ ordinal: c.ordinal, sourceId: c.source_id, sourceTitle: c.source_title, pageStart: c.page_start, pageEnd: c.page_end, at: c.char_start, len: c.char_end - c.char_start, quote: c.quote }),
      ),
      module: { id: entry.module.id, title: entry.module.title, position: entry.module.position },
      moduleLessons: entry.module.lessons.map((l) => ({ id: l.id, title: l.title, completed: completed.has(l.id) })),
      lesson: { id: entry.id, title: entry.title, kind: entry.kind, estMinutes: entry.est_minutes, objectives: entry.objectives },
      position: { index, total: ordered.length, completedCount: completed.size },
      previous: strip(ordered[index - 1]),
      next: strip(ordered[index + 1]),
      content: current?.status === 'ready' ? { versionId: current.id, version: current.version, markdown: current.content_md, adjustment: current.adjustment, fromSources: current.prompt_id === 'source_lesson' } : null,
      live: lessonLiveState(job, jobVersion, current?.status === 'ready' ? current.id : null),
      progress: progress ?? null,
      canRewrite: versionCount < MAX_LESSON_VERSIONS,
      reading: {
        font: prefs?.reading_font ?? 'serif',
        width: prefs?.reading_width ?? 'standard',
        spacing: prefs?.reading_spacing ?? 'standard',
        fontScale: Number(prefs?.font_scale ?? 1),
      },
    };
  });
}
export type LessonView = Awaited<ReturnType<typeof getLesson>>;

/** Live status for the polling endpoint: cheap, no tree load. */
export async function getLessonLive(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  return asUser(ctx.db, userId, async (tx) => {
    const ref = await curriculum.getLessonRef(tx, lessonId);
    if (!ref) throw new ServiceError('not_found', NOT_FOUND);
    const job = await jobs.latestJobForTarget(tx, userId, LESSON_JOB, lessonId);
    if (!job) {
      // Only the owner can see a lesson with no job of theirs; check before revealing its state.
      const tree = await curriculum.getPathTree(tx, ref.path_id);
      if (!tree || tree.owner_id !== userId) throw new ServiceError('not_found', NOT_FOUND);
    }
    const [jobVersion, lesson] = await Promise.all([
      job ? lessons.versionForJob(tx, job.id) : undefined,
      tx.selectFrom('lessons').select('current_version_id').where('id', '=', lessonId).executeTakeFirst(),
    ]);
    return lessonLiveState(job, jobVersion, lesson?.current_version_id ?? null);
  });
}

// ---------------------------------------------------------------------------
// Writing a lesson
// ---------------------------------------------------------------------------

/**
 * Starts writing a lesson: the first version when it has none, or a rewrite with an adjustment.
 * Idempotent while a job is open, so a double click or a second tab does not start two.
 */
export async function requestLesson(ctx: ServiceContext, userId: string, lessonId: string, rawAdjustment: unknown = null) {
  assertUuid(lessonId);
  const adjustment = rawAdjustment === null || rawAdjustment === '' || rawAdjustment === undefined ? null : lessonAdjustmentSchema.safeParse(rawAdjustment);
  if (adjustment && !adjustment.success) throw new ServiceError('validation', 'Choose how the lesson should change.');
  const adj: LessonAdjustment | null = adjustment ? adjustment.data : null;

  const { latest, hasContent, versionCount } = await asUser(ctx.db, userId, async (tx) => {
    const { ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const [latest, versionCount] = await Promise.all([jobs.latestJobForTarget(tx, userId, LESSON_JOB, lessonId), lessons.countVersions(tx, lessonId)]);
    return { latest, hasContent: ordered[index]!.current_version_id !== null, versionCount };
  });
  if (latest && (latest.status === 'queued' || latest.status === 'running')) return { jobId: latest.id, created: false };
  if (!adj && hasContent) return { jobId: null, created: false };
  if (adj && !hasContent) throw new ServiceError('conflict', 'This lesson has not been written yet.');
  if (versionCount >= MAX_LESSON_VERSIONS) throw new ServiceError('conflict', 'This lesson has been rewritten as many times as we allow. Ask the tutor about the parts that are unclear instead.');

  await assertAiAllowed(ctx, userId, 'ai_lesson', 'You have opened or rewritten many new lessons recently. Please try again later today.');
  // Keyed on the latest job, so concurrent requests share one job but a retry after a failure gets a new one.
  const key = `lesson:${lessonId}:${latest?.id ?? 'first'}`;
  const { id, created } = await asSystem(ctx.db, (tx) =>
    jobs.enqueueJob(tx, { userId, kind: LESSON_JOB, payload: { lessonId, adjustment: adj }, idempotencyKey: key, maxAttempts: 3, targetId: lessonId }),
  );
  return { jobId: id, created };
}

/** How often partial text is saved while streaming (the page polls at about the same rate). */
const PARTIAL_WRITE_MS = 900;

function promptInput(tree: PathTree, ordered: OrderedLesson[], index: number, style: string, adjustment: LessonAdjustment | null) {
  const entry = ordered[index]!;
  const concepts = new Map<string, { name: string; summary: string | null }>();
  for (const o of entry.objectives) for (const c of o.concepts) concepts.set(c.id, { name: c.name, summary: null });
  return {
    pathTitle: tree.title,
    subjectName: tree.subject_name,
    levelFrom: tree.level_from,
    levelTo: tree.level_to,
    moduleTitle: entry.module.title,
    moduleSummary: entry.module.summary,
    lessonTitle: entry.title,
    kind: entry.kind,
    estMinutes: entry.est_minutes,
    objectives: entry.objectives.map((o) => ({ statement: o.statement, bloomLevel: o.bloom_level })),
    concepts: [...concepts.values()],
    previousLessons: ordered.slice(Math.max(0, index - 8), index).map((l) => l.title),
    nextLessons: ordered.slice(index + 1, index + 4).map((l) => l.title),
    explanationStyle: style,
    adjustment,
  };
}

/** Worker handler: streams the lesson into a new version, saving partial text as it arrives. */
export const generateLessonJob: JobHandler = async ({ ctx, job, progress }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request is invalid.', false, 'bad lesson job payload');
  const userId = job.user_id;
  const { lessonId, adjustment } = parsed.data;
  if (!ctx.createTextModel) throw new JobError('Lessons can’t be written right now.', true, 'AI not configured');

  const { tree, ordered, index, style } = await asSystem(ctx.db, async (tx) => {
    const loaded = await loadOwnedLesson(tx, userId, lessonId).catch((error) => {
      if (error instanceof ServiceError) throw new JobError('This lesson is no longer available.', false, error.message);
      throw error;
    });
    const prefs = await profiles.getPreferences(tx, userId);
    return { ...loaded, style: prefs?.explanation_style ?? 'balanced' };
  });
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });

  // A lesson of a course from sources is written from its own passages, with citations (D-040). If they
  // are gone (sources removed) or the model can't cite, it is written like any other lesson.
  const sourced = tree.notebook_id ? await loadLessonPassages(ctx, userId, lessonId, tree.notebook_id) : null;
  const citing = sourced !== null && typeof ctx.createTextModel(() => {}).streamCited === 'function';
  const used = citing ? sourceLessonPrompt : lessonPrompt;
  const versionId = await asSystem(ctx.db, (tx) =>
    lessons.startVersion(tx, { lessonId, pathId: tree.id, jobId: job.id, adjustment, promptId: used.id, promptVersion: used.version }),
  );
  await progress(10, 'Writing your lesson');
  if (citing) return writeFromSources(ctx, userId, { lessonId, versionId, sourced: sourced!, input: promptInput(tree, ordered, index, style, adjustment), progress });
  const prompt = lessonPrompt.build(promptInput(tree, ordered, index, style, adjustment));

  let model = 'unknown';
  const ledger = ledgerObserver(ctx, userId);
  const observer: AiObserver = async (record) => {
    model = record.model;
    await ledger(record);
  };
  const target = targetWords(ordered[index]!.est_minutes);
  let text = '';
  let lastWrite = 0;
  try {
    const stream = ctx.createTextModel(observer).streamText({
      feature: lessonPrompt.feature,
      promptId: lessonPrompt.id,
      promptVersion: lessonPrompt.version,
      payload: prompt,
    });
    for await (const delta of stream) {
      text += delta;
      const now = Date.now();
      if (now - lastWrite >= PARTIAL_WRITE_MS) {
        lastWrite = now;
        await asSystem(ctx.db, (tx) => lessons.writePartial(tx, versionId, cleanLessonMarkdown(text)));
        await progress(writingProgress(countWords(text), target), 'Writing your lesson');
      }
    }
    const content = cleanLessonMarkdown(text);
    if (countWords(content) < 80) throw new JobError('The lesson came back too short. Please try again.', true, `short lesson: ${countWords(content)} words`);
    await asSystem(ctx.db, (tx) => lessons.finishVersion(tx, versionId, content, model));
  } catch (error) {
    await asSystem(ctx.db, (tx) => lessons.failVersion(tx, versionId));
    throw error;
  }
  return { lessonId, versionId };
};

/** The notebook passages a lesson is written from, cut as for study materials, in the assigned order. */
async function loadLessonPassages(ctx: ServiceContext, userId: string, lessonId: string, notebookId: string) {
  return asSystem(ctx.db, async (tx) => {
    const refs = await lessons.lessonPassages(tx, lessonId);
    if (refs.length === 0) return null;
    const segments = await studyMaterials.sourceSegments(tx, [...new Set(refs.map((r) => r.source_id))]);
    const byChunk = new Map(segments.map((s) => [s.chunk_id, s]));
    const chosen = refs.map((r) => byChunk.get(r.chunk_id)).filter((s) => s !== undefined);
    if (chosen.length === 0) return null;
    const notebook = await research.getNotebook(tx, userId, notebookId);
    return { notebookTitle: notebook?.title ?? 'Notebook', segments: chosen };
  });
}

/** Streams a lesson from its passages with citations enabled, then keeps only the citations that check out. */
async function writeFromSources(
  ctx: ServiceContext,
  userId: string,
  w: {
    lessonId: string;
    versionId: string;
    sourced: NonNullable<Awaited<ReturnType<typeof loadLessonPassages>>>;
    input: ReturnType<typeof promptInput>;
    progress: (percent: number, stage: string) => Promise<void>;
  },
) {
  const { segments } = w.sourced;
  const sent: SentPassage[] = segments.map((s) => ({
    chunkId: s.chunk_id,
    sourceId: s.source_id,
    sourceTitle: s.source_title,
    pageStart: s.page_start,
    pageEnd: s.page_end,
    charStart: s.char_start,
    blocks: citableBlocks(s.text),
  }));
  const results: CitableResult[] = segments.map((s, i) => ({
    source: `chunk:${s.chunk_id}`,
    title: passageTitle({ sourceTitle: s.source_title, pageStart: s.page_start, pageEnd: s.page_end, headingPath: s.heading_path }),
    blocks: sent[i]!.blocks.map((b) => b.text),
  }));
  const request = buildSourceLessonRequest({ ...w.input, notebookTitle: w.sourced.notebookTitle });

  let record: AiRequestRecord | null = null;
  const ledger = ledgerObserver(ctx, userId);
  const observer: AiObserver = async (r) => {
    record = r;
    await ledger(r);
  };
  const model = ctx.createTextModel!(observer);
  const target = targetWords(w.input.estMinutes);
  let text = '';
  let lastWrite = 0;
  try {
    for await (const event of model.streamCited!({
      feature: sourceLessonPrompt.feature,
      promptId: sourceLessonPrompt.id,
      promptVersion: sourceLessonPrompt.version,
      system: request.system,
      history: [],
      results,
      question: request.question,
    })) {
      if (event.type === 'text') {
        text += event.text;
        const now = Date.now();
        if (now - lastWrite >= PARTIAL_WRITE_MS) {
          lastWrite = now;
          await asSystem(ctx.db, (tx) => lessons.writePartial(tx, w.versionId, cleanLessonMarkdown(text)));
          await w.progress(writingProgress(countWords(text), target), 'Writing your lesson');
        }
        continue;
      }
      const answer = assembleAnswer(event.blocks, sent);
      const content = cleanLessonMarkdown(answer.content);
      if (countWords(content) < 80) throw new JobError('The lesson came back too short. Please try again.', true, `short lesson: ${countWords(content)} words`);
      const r = record as AiRequestRecord | null;
      await asSystem(ctx.db, (tx) => lessons.finishVersion(tx, w.versionId, content, r?.model ?? 'unknown', answer.citations));
      return { lessonId: w.lessonId, versionId: w.versionId, citations: answer.citations.length, dropped: answer.dropped };
    }
    throw new AiError('truncated', 'stream ended without a final message', true);
  } catch (error) {
    await asSystem(ctx.db, (tx) => lessons.failVersion(tx, w.versionId));
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Progress and reading preferences
// ---------------------------------------------------------------------------

export async function recordActivity(ctx: ServiceContext, userId: string, lessonId: string, raw: unknown) {
  assertUuid(lessonId);
  const parsed = lessonActivitySchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const { ordered, index } = await asUser(ctx.db, userId, async (tx) => {
    const loaded = await loadOwnedLesson(tx, userId, lessonId);
    await lessons.recordActivity(tx, { userId, lessonId, pathId: loaded.tree.id, addSeconds: parsed.data.seconds, position: parsed.data.position });
    return loaded;
  });
  if (parsed.data.seconds > 0) await asSystem(ctx.db, (tx) => recordStudy(tx, userId, ctx.now(), { readingSeconds: parsed.data.seconds }));
  // Reading this lesson (not just opening it) starts writing the next one, so it is ready when they get there.
  const current = ordered[index]!;
  if (parsed.data.seconds >= PREWRITE_AFTER_SECONDS && current.current_version_id) await prewriteNextLesson(ctx, userId, ordered, index);
}

/**
 * Writes the lesson after this one ahead of time (D-039): only the very next lesson, only if it has never
 * been written or requested, and only within the learner's lesson rate limit and monthly budget. Never
 * throws: when it can't start, the lesson is written on first open as before. A written-ahead lesson does
 * not write the one after it; that waits until the learner reads it.
 */
async function prewriteNextLesson(ctx: ServiceContext, userId: string, ordered: OrderedLesson[], index: number): Promise<string | null> {
  const next = ordered[index + 1];
  if (!next || next.current_version_id || !ctx.createTextModel) return null;
  try {
    const latest = await asUser(ctx.db, userId, (tx) => jobs.latestJobForTarget(tx, userId, LESSON_JOB, next.id));
    if (latest) return null;
    await assertAiAllowed(ctx, userId, 'ai_lesson', 'rate limited');
    // The same key as a first open, so opening the lesson meanwhile joins this job instead of starting another.
    const { id } = await asSystem(ctx.db, (tx) =>
      jobs.enqueueJob(tx, { userId, kind: LESSON_JOB, payload: { lessonId: next.id, adjustment: null, prewrite: true }, idempotencyKey: `lesson:${next.id}:first`, maxAttempts: 3, targetId: next.id }),
    );
    return id;
  } catch {
    // Over the rate limit or budget, or a database hiccup: the reading beat still counts.
    return null;
  }
}

/** Marks a lesson read (or not). Completing every lesson completes the enrolment. Completion is not mastery. */
export async function setLessonCompleted(ctx: ServiceContext, userId: string, lessonId: string, completed: boolean) {
  assertUuid(lessonId);
  const result = await asUser(ctx.db, userId, async (tx) => {
    const { tree, ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const wasCompleted = (await lessons.getProgress(tx, userId, lessonId))?.status === 'completed';
    await lessons.setCompleted(tx, { userId, lessonId, pathId: tree.id, completed });
    const done = new Set((await lessons.listPathProgress(tx, userId, tree.id)).filter((p) => p.status === 'completed').map((p) => p.lesson_id));
    const allDone = ordered.every((l) => done.has(l.id));
    await tx
      .updateTable('enrollments')
      .set({ status: allDone ? 'completed' : 'active' })
      .where('user_id', '=', userId)
      .where('path_id', '=', tree.id)
      .where('status', 'in', allDone ? ['active'] : ['completed'])
      .execute();
    return { next: ordered[index + 1] ? { id: ordered[index + 1]!.id, title: ordered[index + 1]!.title } : null, pathCompleted: allDone, newlyCompleted: completed && !wasCompleted };
  });
  if (result.newlyCompleted) await asSystem(ctx.db, (tx) => recordStudy(tx, userId, ctx.now(), { lessonsCompleted: 1 }));
  return { next: result.next, pathCompleted: result.pathCompleted };
}

/** Per-lesson status for a path page, plus the lesson to continue with. */
export async function getPathProgress(ctx: ServiceContext, userId: string, tree: PathTree) {
  const rows = await asUser(ctx.db, userId, (tx) => lessons.listPathProgress(tx, userId, tree.id));
  const byLesson = new Map(rows.map((r) => [r.lesson_id, r.status]));
  const ordered = orderLessons(tree.modules).map((l) => l.id);
  const completed = new Set(rows.filter((r) => r.status === 'completed').map((r) => r.lesson_id));
  return { byLesson, completedCount: completed.size, total: ordered.length, nextLessonId: nextLessonId(ordered, completed) };
}

/** The next lesson for each active path (for Home and the paths list). */
export async function nextLessons(ctx: ServiceContext, userId: string, pathIds: string[]) {
  const result = new Map<string, { lessonId: string; title: string; completedCount: number; total: number } | null>();
  await asUser(ctx.db, userId, async (tx) => {
    for (const pathId of pathIds) {
      const tree = await curriculum.getPathTree(tx, pathId);
      if (!tree) continue;
      const ordered = orderLessons(tree.modules);
      const completed = new Set((await lessons.listPathProgress(tx, userId, pathId)).filter((p) => p.status === 'completed').map((p) => p.lesson_id));
      const nextId = nextLessonId(
        ordered.map((l) => l.id),
        completed,
      );
      const next = ordered.find((l) => l.id === nextId);
      result.set(pathId, next ? { lessonId: next.id, title: next.title, completedCount: completed.size, total: ordered.length } : null);
    }
  });
  return result;
}

export async function updateReadingPreferences(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = readingPreferencesSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const p = parsed.data;
  await asUser(ctx.db, userId, (tx) =>
    profiles.updatePreferences(tx, userId, { reading_font: p.readingFont, reading_width: p.readingWidth, reading_spacing: p.readingSpacing, font_scale: p.fontScale }),
  );
}
