import { curriculumPrompt, curriculumRepairTurn, type CurriculumOutput } from '@lumen/ai';
import { asSystem, asUser, curriculum, goals, jobs, profiles, subjects } from '@lumen/db';
import { z } from 'zod';
import { mergeAcyclic, normalizeCurriculum, pathRequestSchema, type CurriculumDraft, type NormalizedCurriculum } from '../domain';
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, modelFor } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';

export const CURRICULUM_JOB = 'curriculum.generate';
/** A course from a notebook's sources (R5); declared here so path generations list both. */
export const NOTEBOOK_COURSE_JOB = 'notebook_course.generate';

// Compile-time guarantee that the model's output type is what the domain validates.
const assertDraftShape = (o: CurriculumOutput): CurriculumDraft => o;
void assertDraftShape;

const jobPayloadSchema = z.object({
  topic: z.string(),
  notes: z.string().nullable(),
  currentLevel: z.number().int().min(0).max(5),
  targetLevel: z.number().int().min(0).max(5),
  goalId: z.string().nullable(),
  subjectId: z.string().nullable(),
  explanationStyle: z.string(),
  weeklyMinutes: z.number().int().positive(),
});
type JobPayload = z.infer<typeof jobPayloadSchema>;

// ---------------------------------------------------------------------------
// Requesting a path
// ---------------------------------------------------------------------------

export async function requestPath(ctx: ServiceContext, userId: string, raw: unknown, requestKey: string | null) {
  const parsed = pathRequestSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const req = parsed.data;

  const { subjectId, prefs } = await asUser(ctx.db, userId, async (tx) => {
    let subjectId = req.subjectId;
    if (req.goalId) {
      const goal = (await goals.listGoals(tx, userId, ['active', 'paused', 'achieved', 'archived'])).find((g) => g.id === req.goalId);
      if (!goal) throw new ServiceError('validation', 'That goal no longer exists.', { goalId: ['Choose one of your goals'] });
      subjectId ??= goal.subject_id;
    }
    if (subjectId && !(await subjects.subjectExists(tx, subjectId))) {
      throw new ServiceError('validation', 'Please correct the highlighted fields.', { subjectId: ['Choose a subject from the list'] });
    }
    const open = [...(await jobs.listOpenJobs(tx, userId, CURRICULUM_JOB)), ...(await jobs.listOpenJobs(tx, userId, NOTEBOOK_COURSE_JOB))];
    if (open.length > 0) throw new ServiceError('conflict', 'A learning path is already being prepared. Wait for it to finish before starting another.');
    const prefs = await profiles.getPreferences(tx, userId);
    return { subjectId, prefs };
  });

  await assertAiAllowed(ctx, userId, 'ai_curriculum', 'You have started several learning paths recently. Please try again later today.');

  const payload: JobPayload = {
    topic: req.topic,
    notes: req.notes,
    currentLevel: req.currentLevel,
    targetLevel: req.targetLevel,
    goalId: req.goalId,
    subjectId,
    explanationStyle: prefs?.explanation_style ?? 'balanced',
    weeklyMinutes: prefs?.weekly_minutes_target ?? 180,
  };
  const key = requestKey && /^[\w-]{8,100}$/.test(requestKey) ? requestKey : null;
  const { id } = await asSystem(ctx.db, (tx) => jobs.enqueueJob(tx, { userId, kind: CURRICULUM_JOB, payload, idempotencyKey: key, maxAttempts: 2 }));
  return { jobId: id };
}

export async function getGeneration(ctx: ServiceContext, userId: string, jobId: string) {
  if (!z.uuid().safeParse(jobId).success) throw new ServiceError('not_found', 'That request was not found.');
  const job = await asUser(ctx.db, userId, (tx) => jobs.getJob(tx, jobId));
  if (!job) throw new ServiceError('not_found', 'That request was not found.');
  return job;
}

/** Generations to show on the paths page: anything in progress, plus failures from the last day. */
export async function listGenerations(ctx: ServiceContext, userId: string) {
  const recent = await asUser(ctx.db, userId, async (tx) =>
    [...(await jobs.listRecentJobs(tx, userId, CURRICULUM_JOB, 5)), ...(await jobs.listRecentJobs(tx, userId, NOTEBOOK_COURSE_JOB, 5))]
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .slice(0, 5),
  );
  const dayAgo = ctx.now().getTime() - 86_400_000;
  return recent.filter((j) => j.status === 'queued' || j.status === 'running' || (j.status === 'failed' && j.created_at.getTime() > dayAgo));
}

export async function cancelGeneration(ctx: ServiceContext, userId: string, jobId: string) {
  if (!z.uuid().safeParse(jobId).success) throw new ServiceError('not_found', 'That request was not found.');
  const ok = await asSystem(ctx.db, (tx) => jobs.cancelQueuedJob(tx, jobId, userId));
  if (!ok) throw new ServiceError('conflict', 'This request has already started and can’t be cancelled. You can delete the draft when it is ready.');
}

// ---------------------------------------------------------------------------
// Background job: generate, validate (one repair round), save as a draft
// ---------------------------------------------------------------------------

export const generateCurriculumJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request was incomplete. Please start a new one.', false, 'invalid job payload');
  const p = parsed.data;
  const userId = job.user_id;

  // The budget may have run out since the request was queued.
  await assertWithinBudget(ctx, userId);

  const subject = p.subjectId
    ? await ctx.db.selectFrom('subjects').select(['id', 'name']).where('id', '=', p.subjectId).executeTakeFirst()
    : undefined;

  await progress(10, 'Designing your path');
  const model = modelFor(ctx, userId);
  const payload = curriculumPrompt.build({
    topic: p.topic,
    notes: p.notes,
    currentLevel: p.currentLevel,
    targetLevel: p.targetLevel,
    explanationStyle: p.explanationStyle,
    weeklyMinutes: p.weeklyMinutes,
    subjectName: subject?.name ?? null,
  });
  const request = { feature: curriculumPrompt.feature, promptId: curriculumPrompt.id, promptVersion: curriculumPrompt.version, schema: curriculumPrompt.schema };

  let { data, record } = await model.generateStructured({ ...request, payload });
  let result = normalizeCurriculum(data);

  if (result.problems.length > 0) {
    await progress(55, 'Checking the order of topics');
    ({ data, record } = await model.generateStructured({
      ...request,
      payload: {
        system: payload.system,
        messages: [...payload.messages, { role: 'assistant', content: JSON.stringify(data) }, { role: 'user', content: curriculumRepairTurn(result.problems) }],
      },
    }));
    result = normalizeCurriculum(data);
    if (result.problems.length > 0) {
      throw new JobError(
        'We couldn’t build a consistent learning path for this topic. Try narrowing it down or describing it differently.',
        false,
        `validation failed after repair: ${result.problems.join(' | ')}`,
      );
    }
  }

  await progress(85, 'Saving your path');
  if (await cancelled()) return { cancelled: true };
  const pathId = await savePath(ctx, userId, { subjectId: p.subjectId, goalId: p.goalId, notebookId: null }, result.curriculum, {
    model: record.model,
    jobId: job.id,
    promptId: curriculumPrompt.id,
    promptVersion: curriculumPrompt.version,
  });
  return { pathId };
};

/**
 * Saves a generated curriculum as a draft path: concepts into the shared graph (cycles refused), then the
 * path tree. A course from sources also passes its notebook and each lesson's passages (by module, then lesson).
 */
export async function savePath(
  ctx: ServiceContext,
  userId: string,
  p: { subjectId: string | null; goalId: string | null; notebookId: string | null },
  c: NormalizedCurriculum,
  meta: { model: string; jobId: string; promptId: string; promptVersion: number },
  lessonChunkIds?: string[][][],
) {
  return asSystem(ctx.db, async (tx) => {
    // Serialise writers per subject so concurrent generations cannot jointly create a cycle.
    await curriculum.lockConceptGraph(tx, p.subjectId);
    const ids = await curriculum.upsertConcepts(tx, p.subjectId, c.concepts);
    const id = (slug: string) => ids.get(slug)!;
    const existing = await curriculum.listSubjectPrerequisiteEdges(tx, p.subjectId);
    const { accepted } = mergeAcyclic(
      existing.map((e) => ({ from: e.from_concept_id, to: e.to_concept_id })),
      c.edges.map((e) => ({ from: id(e.from), to: id(e.to) })),
    );
    await curriculum.insertPrerequisiteEdges(tx, accepted);

    // The goal may have been deleted while the job ran.
    const goalId = p.goalId ? ((await tx.selectFrom('learning_goals').select('id').where('id', '=', p.goalId).executeTakeFirst())?.id ?? null) : null;
    return curriculum.insertPath(tx, {
      ownerId: userId,
      subjectId: p.subjectId,
      goalId,
      title: c.title,
      description: c.description,
      levelFrom: c.levelFrom,
      levelTo: c.levelTo,
      estimatedMinutes: c.estimatedMinutes,
      generationJobId: meta.jobId,
      promptId: meta.promptId,
      promptVersion: meta.promptVersion,
      model: meta.model,
      notebookId: p.notebookId,
      prerequisiteConceptIds: c.assumedSlugs.map(id),
      modules: c.modules.map((m, mi) => ({
        title: m.title,
        summary: m.summary,
        milestone: m.milestone,
        lessons: m.lessons.map((l, li) => ({
          chunkIds: lessonChunkIds?.[mi]?.[li],
          title: l.title,
          kind: l.kind,
          estMinutes: l.estMinutes,
          objectives: l.objectives.map((o) => ({ statement: o.statement, bloomLevel: o.bloomLevel, conceptIds: o.conceptSlugs.map(id) })),
        })),
      })),
    });
  });
}

// ---------------------------------------------------------------------------
// Viewing and editing paths
// ---------------------------------------------------------------------------

export async function listPaths(ctx: ServiceContext, userId: string) {
  return asUser(ctx.db, userId, (tx) => curriculum.listPaths(tx, userId, ['draft', 'active']));
}

export async function getPath(ctx: ServiceContext, userId: string, pathId: string) {
  if (!z.uuid().safeParse(pathId).success) throw new ServiceError('not_found', 'Learning path not found');
  const tree = await asUser(ctx.db, userId, (tx) => curriculum.getPathTree(tx, pathId));
  if (!tree || tree.owner_id !== userId) throw new ServiceError('not_found', 'Learning path not found');
  return tree;
}

const titleSchema = z.string().trim().min(1, 'Enter a title').max(200, 'Keep the title under 200 characters');
const pathTextSchema = z.object({
  title: z.string().trim().min(3, 'Enter a title of at least 3 characters').max(200, 'Keep the title under 200 characters'),
  description: z
    .string()
    .trim()
    .max(2000, 'Keep the description under 2000 characters')
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function updatePathText(ctx: ServiceContext, userId: string, pathId: string, raw: unknown) {
  const parsed = pathTextSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  await getPath(ctx, userId, pathId);
  await asUser(ctx.db, userId, (tx) => curriculum.updatePathText(tx, pathId, parsed.data));
}

async function requireDraft(ctx: ServiceContext, userId: string, pathId: string) {
  const path = await getPath(ctx, userId, pathId);
  if (path.status !== 'draft') throw new ServiceError('conflict', 'This path has been accepted, so its lessons can no longer be changed.');
  return path;
}

function findModule(path: Awaited<ReturnType<typeof getPath>>, moduleId: string) {
  const mod = path.modules.find((m) => m.id === moduleId);
  if (!mod) throw new ServiceError('not_found', 'Module not found');
  return mod;
}

function findLesson(path: Awaited<ReturnType<typeof getPath>>, lessonId: string) {
  for (const m of path.modules) {
    const lesson = m.lessons.find((l) => l.id === lessonId);
    if (lesson) return { module: m, lesson };
  }
  throw new ServiceError('not_found', 'Lesson not found');
}

export async function renameItem(ctx: ServiceContext, userId: string, pathId: string, target: { type: 'module' | 'lesson'; id: string }, rawTitle: unknown) {
  const parsed = titleSchema.safeParse(rawTitle);
  if (!parsed.success) throw validationError(parsed.error.issues.map((i) => ({ ...i, path: ['title'] })));
  const path = await requireDraft(ctx, userId, pathId);
  if (target.type === 'module') findModule(path, target.id);
  else findLesson(path, target.id);
  await asUser(ctx.db, userId, (tx) =>
    target.type === 'module' ? curriculum.renameModule(tx, target.id, parsed.data) : curriculum.renameLesson(tx, target.id, parsed.data),
  );
}

export async function moveItem(ctx: ServiceContext, userId: string, pathId: string, target: { type: 'module' | 'lesson'; id: string }, direction: -1 | 1) {
  const path = await requireDraft(ctx, userId, pathId);
  if (target.type === 'module') findModule(path, target.id);
  else findLesson(path, target.id);
  await asUser(ctx.db, userId, (tx) => (target.type === 'module' ? curriculum.moveModule(tx, target.id, direction) : curriculum.moveLesson(tx, target.id, direction)));
}

/** Removes a lesson (and its module, if it was the module's last lesson). A path keeps at least one lesson. */
export async function removeLesson(ctx: ServiceContext, userId: string, pathId: string, lessonId: string) {
  const path = await requireDraft(ctx, userId, pathId);
  const { module } = findLesson(path, lessonId);
  const total = path.modules.reduce((n, m) => n + m.lessons.length, 0);
  if (total <= 1) throw new ServiceError('conflict', 'A path needs at least one lesson. Delete the whole draft instead.');
  await asUser(ctx.db, userId, async (tx) => {
    await curriculum.deleteLesson(tx, lessonId);
    if (module.lessons.length === 1) await curriculum.deleteModule(tx, module.id);
  });
  await asSystem(ctx.db, (tx) => curriculum.refreshEstimatedMinutes(tx, pathId));
}

export async function removeModule(ctx: ServiceContext, userId: string, pathId: string, moduleId: string) {
  const path = await requireDraft(ctx, userId, pathId);
  findModule(path, moduleId);
  if (path.modules.length <= 1) throw new ServiceError('conflict', 'A path needs at least one module. Delete the whole draft instead.');
  await asUser(ctx.db, userId, (tx) => curriculum.deleteModule(tx, moduleId));
  await asSystem(ctx.db, (tx) => curriculum.refreshEstimatedMinutes(tx, pathId));
}

/** Accepts a draft: it becomes an active path the learner is enrolled in. */
export async function acceptPath(ctx: ServiceContext, userId: string, pathId: string) {
  const path = await requireDraft(ctx, userId, pathId);
  if (path.modules.length === 0 || path.modules.some((m) => m.lessons.length === 0)) {
    throw new ServiceError('conflict', 'Every module needs at least one lesson before you can start this path.');
  }
  await asUser(ctx.db, userId, async (tx) => {
    const goal = path.goal_id ? (await goals.listGoals(tx, userId, ['active', 'paused'])).find((g) => g.id === path.goal_id) : undefined;
    await curriculum.setPathStatus(tx, pathId, 'active', ctx.now());
    await curriculum.enroll(tx, userId, pathId, goal?.deadline ?? null);
  });
}

export async function archivePath(ctx: ServiceContext, userId: string, pathId: string) {
  const path = await getPath(ctx, userId, pathId);
  if (path.status !== 'active') throw new ServiceError('conflict', 'Only an active path can be archived.');
  await asUser(ctx.db, userId, (tx) => curriculum.setPathStatus(tx, pathId, 'archived'));
}

export async function deletePath(ctx: ServiceContext, userId: string, pathId: string) {
  await getPath(ctx, userId, pathId);
  await asUser(ctx.db, userId, (tx) => curriculum.deletePath(tx, pathId));
}
