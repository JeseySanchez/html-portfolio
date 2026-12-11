import { notebookCoursePrompt, notebookCourseRepairTurn, type NotebookCourseOutput } from '@lumen/ai';
import { asSystem, asUser, curriculum, jobs, profiles, research, studyMaterials, type Executor } from '@lumen/db';
import { z } from 'zod';
import { COURSE, courseRequestSchema, normalizeNotebookCourse, type CourseDraft } from '../domain/notebook-course';
import { MATERIALS, defaultSelection, readingEstimate } from '../domain/study-materials';
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, modelFor } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { NOTEBOOK_COURSE_JOB, CURRICULUM_JOB, savePath } from './curriculum';
import { assertUuid } from './lessons';
import type { MaterialSourceOption } from './study-materials';

/**
 * Courses made from a notebook's sources (Research Lab R5, D-040). The design reads the chosen sources
 * whole, like a study material, and becomes an ordinary draft learning path (reviewed and accepted as
 * usual) that remembers its notebook. Each lesson keeps the passages the design assigned to it; lessons
 * are written from those passages with checked citations (services/lessons.ts).
 */

export { NOTEBOOK_COURSE_JOB };
const NOTEBOOK_NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
const SOURCES_NOT_READY = 'Choose sources from this notebook that have finished processing.';

// Compile-time guarantee that the model's output type is what the domain validates.
const assertDraftShape = (o: NotebookCourseOutput): CourseDraft => o;
void assertDraftShape;

const jobPayloadSchema = z.object({
  notebookId: z.uuid(),
  sourceIds: z.array(z.uuid()).min(1).max(50),
  currentLevel: z.number().int().min(0).max(5),
  targetLevel: z.number().int().min(0).max(5),
  focus: z.string().max(COURSE.focusMaxChars).nullable(),
  explanationStyle: z.string(),
  weeklyMinutes: z.number().int().positive(),
});

type JobRow = NonNullable<Awaited<ReturnType<typeof jobs.latestJobForTarget>>>;

export interface CourseJobView {
  id: string;
  status: JobRow['status'];
  progress: number;
  stage: string | null;
  errorMessage: string | null;
}

export interface NotebookCourseRow {
  id: string;
  title: string;
  status: 'draft' | 'active' | 'archived';
  lessonCount: number;
  createdAt: Date;
}

async function sourceOptions(tx: Executor, userId: string, notebookId: string): Promise<MaterialSourceOption[]> {
  const [sources, lengths] = await Promise.all([research.listSources(tx, userId, notebookId), studyMaterials.sourceTextLengths(tx, notebookId)]);
  return sources
    .filter((s) => s.status === 'ready' && lengths.has(s.id))
    .map((s) => {
      const chars = lengths.get(s.id)!;
      return { id: s.id, title: s.title, chars, pages: Math.max(1, Math.round(chars / MATERIALS.charsPerPage)) };
    });
}

/** The courses section of a notebook: courses made from it, one being designed, and what a new one could read. */
export async function getCoursePanel(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  return asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const [options, rows, job, openPaths] = await Promise.all([
      sourceOptions(tx, userId, notebookId),
      curriculum.listNotebookPaths(tx, userId, notebookId),
      jobs.latestJobForTarget(tx, userId, NOTEBOOK_COURSE_JOB, notebookId),
      Promise.all([jobs.listOpenJobs(tx, userId, CURRICULUM_JOB), jobs.listOpenJobs(tx, userId, NOTEBOOK_COURSE_JOB)]),
    ]);
    const courses: NotebookCourseRow[] = rows.map((r) => ({ id: r.id, title: r.title, status: r.status, lessonCount: Number(r.lesson_count ?? 0), createdAt: r.created_at }));
    const newest = courses[0]?.createdAt ?? null;
    const active = job && (job.status === 'queued' || job.status === 'running');
    const failedSinceLast = job && job.status === 'failed' && (newest === null || newest < job.created_at);
    const otherOpen = openPaths.flat().some((j) => j.id !== job?.id);
    return {
      notebook: { id: notebook.id, title: notebook.title },
      available: ctx.createTextModel !== null,
      sources: options,
      defaultSourceIds: defaultSelection(options),
      cap: { chars: MATERIALS.inputCharsCap, pages: Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage) },
      courses,
      job: active || failedSinceLast ? ({ id: job.id, status: job.status, progress: job.progress, stage: job.stage, errorMessage: job.error_message } satisfies CourseJobView) : null,
      /** Another path or course is being prepared, so a new one can't start yet. */
      busy: otherOpen,
      limits: { focusMaxChars: COURSE.focusMaxChars },
    };
  });
}
export type CoursePanelView = Awaited<ReturnType<typeof getCoursePanel>>;

/** Validates the request and queues the course design. Returns the job to follow on the path progress page. */
export async function requestCourse(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const parsed = courseRequestSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;
  const sourceIds = [...new Set(input.sourceIds)];

  const prefs = await asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const options = await sourceOptions(tx, userId, notebookId);
    const chosen = sourceIds.map((id) => options.find((o) => o.id === id));
    if (chosen.some((o) => !o)) throw new ServiceError('validation', SOURCES_NOT_READY, { sourceIds: [SOURCES_NOT_READY] });
    const estimate = readingEstimate(chosen.map((o) => ({ id: o!.id, chars: o!.chars })));
    if (!estimate.fits) {
      const msg = `These sources are about ${estimate.pages} pages; one course can read about ${Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage)}. Choose fewer.`;
      throw new ServiceError('validation', msg, { sourceIds: [msg] });
    }
    const open = [...(await jobs.listOpenJobs(tx, userId, CURRICULUM_JOB)), ...(await jobs.listOpenJobs(tx, userId, NOTEBOOK_COURSE_JOB))];
    if (open.length > 0) throw new ServiceError('conflict', 'A learning path is already being prepared. Wait for it to finish before starting another.');
    return profiles.getPreferences(tx, userId);
  });
  if (!ctx.createTextModel) throw new ServiceError('ai_unavailable', 'Making courses isn’t available right now.');
  await assertAiAllowed(ctx, userId, 'ai_curriculum', 'You have started several learning paths recently. Please try again later today.');

  const payload: z.infer<typeof jobPayloadSchema> = {
    notebookId,
    sourceIds,
    currentLevel: input.currentLevel,
    targetLevel: input.targetLevel,
    focus: input.focus,
    explanationStyle: prefs?.explanation_style ?? 'balanced',
    weeklyMinutes: prefs?.weekly_minutes_target ?? 180,
  };
  const { id } = await asSystem(ctx.db, (tx) => jobs.enqueueJob(tx, { userId, kind: NOTEBOOK_COURSE_JOB, payload, maxAttempts: 2, targetId: notebookId }));
  return { jobId: id };
}

/** Worker handler: reads the chosen sources whole, designs the course (one repair round) and saves it as a draft path. */
export const generateNotebookCourseJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request was incomplete. Please start a new one.', false, 'invalid course job payload');
  const p = parsed.data;
  const userId = job.user_id;

  const loaded = await asSystem(ctx.db, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, p.notebookId);
    if (!notebook) throw new JobError('This notebook was deleted.', false);
    return { notebook, segments: await studyMaterials.sourceSegments(tx, p.sourceIds) };
  });
  if (loaded.segments.length === 0) throw new JobError('None of the chosen sources is available any more.', false);
  const chars = loaded.segments.reduce((sum, s) => sum + s.text.length, 0);
  if (chars > MATERIALS.inputCharsCap * 1.05) throw new JobError('These sources have grown too long for one course. Choose fewer.', false, `input ${chars} chars`);
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });

  await progress(10, 'Reading your sources');
  const model = modelFor(ctx, userId);
  const passages = loaded.segments.map((s, i) => ({ n: i + 1, sourceTitle: s.source_title, pageStart: s.page_start, pageEnd: s.page_end, text: s.text }));
  const payload = notebookCoursePrompt.build({
    notebookTitle: loaded.notebook.title,
    passages,
    currentLevel: p.currentLevel,
    targetLevel: p.targetLevel,
    explanationStyle: p.explanationStyle,
    weeklyMinutes: p.weeklyMinutes,
    focus: p.focus,
  });
  const request = { feature: notebookCoursePrompt.feature, promptId: notebookCoursePrompt.id, promptVersion: notebookCoursePrompt.version, schema: notebookCoursePrompt.schema };

  let { data, record } = await model.generateStructured({ ...request, payload });
  let result = normalizeNotebookCourse(data, passages.length, p.focus !== null);
  if (result.problems.length > 0) {
    await progress(60, 'Checking the order of topics');
    ({ data, record } = await model.generateStructured({
      ...request,
      payload: { ...payload, messages: [...payload.messages, { role: 'assistant', content: JSON.stringify(data) }, { role: 'user', content: notebookCourseRepairTurn(result.problems) }] },
    }));
    result = normalizeNotebookCourse(data, passages.length, p.focus !== null);
    if (result.problems.length > 0) {
      throw new JobError('We couldn’t build a consistent course from these sources. Try a narrower focus or different sources.', false, `validation failed after repair: ${result.problems.join(' | ')}`);
    }
  }

  await progress(85, 'Saving your course');
  if (await cancelled()) return { cancelled: true };
  const chunkIds = result.passages.map((m) => m.map((l) => l.map((n) => loaded.segments[n - 1]!.chunk_id)));
  const pathId = await savePath(
    ctx,
    userId,
    { subjectId: null, goalId: null, notebookId: p.notebookId },
    result.curriculum,
    { model: record.model, jobId: job.id, promptId: notebookCoursePrompt.id, promptVersion: notebookCoursePrompt.version },
    chunkIds,
  );
  return { pathId };
};
