import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type CurriculumOutput, type TextModel } from '@lumen/ai';
import { asSystem, createDb, curriculum, ops, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { curriculumService, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

let db: Db;
const now = new Date('2026-12-11T12:00:00Z');

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

/** Test-only TextModel double (D-014): returns the scripted outputs in order and reports usage. */
function scripted(outputs: (CurriculumOutput | AiError)[]) {
  const calls: { messages: number }[] = [];
  const factory = (observer: AiObserver): TextModel => ({
    provider: 'test',
    async generateStructured(req) {
      const next = outputs.shift();
      if (next === undefined) throw new Error('scripted model ran out of outputs');
      calls.push({ messages: req.payload.messages.length });
      const record = {
        feature: req.feature,
        provider: 'test',
        model: 'claude-opus-5-5',
        promptId: req.promptId,
        promptVersion: req.promptVersion,
        usage: { inputTokens: 3000, outputTokens: 9000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        costUsd: next instanceof AiError ? 0 : 0.19,
        latencyMs: 5,
        stopReason: 'end_turn',
        status: next instanceof AiError ? ('error' as const) : ('ok' as const),
        errorCode: next instanceof AiError ? next.code : null,
      };
      await observer(record);
      if (next instanceof AiError) throw next;
      return { data: req.schema.parse(next), record };
    },
    async *streamText() {},
  });
  return { factory, calls };
}

const ctx = (createTextModel: ServiceContext['createTextModel'] = null): ServiceContext => ({ db, createTextModel, now: () => now });
const run = (c: ServiceContext) => runNextJob(c, { workerId: `test-${randomUUID()}`, handlers: JOB_HANDLERS, retryBaseMs: 10 });

function good(key = 'py'): CurriculumOutput {
  return {
    title: 'Python for data analysis',
    description: 'For beginners who want to analyse data.',
    level_from: 0,
    level_to: 2,
    concepts: [
      { key: `${key}-variables`, name: 'Variables', summary: 'Named values.', difficulty: 1 },
      { key: `${key}-loops`, name: 'Loops', summary: 'Repetition.', difficulty: 2 },
      { key: `${key}-files`, name: 'Reading files', summary: 'Loading data.', difficulty: 2 },
    ],
    assumed_prior_knowledge: [],
    prerequisites: [
      { concept: `${key}-loops`, requires: `${key}-variables` },
      { concept: `${key}-files`, requires: `${key}-loops` },
    ],
    modules: [
      {
        title: 'Basics',
        summary: 'Core ideas.',
        milestone: false,
        lessons: [
          { title: 'Variables', kind: 'lesson', est_minutes: 20, objectives: [{ statement: 'Store values in variables', bloom_level: 'apply', concepts: [`${key}-variables`] }] },
          { title: 'Loops', kind: 'lesson', est_minutes: 25, objectives: [{ statement: 'Repeat work with loops', bloom_level: 'apply', concepts: [`${key}-loops`] }] },
        ],
      },
      {
        title: 'Working with data',
        summary: 'Real files.',
        milestone: true,
        lessons: [{ title: 'Reading a CSV', kind: 'exercise', est_minutes: 30, objectives: [{ statement: 'Load a CSV file', bloom_level: 'apply', concepts: [`${key}-files`] }] }],
      },
    ],
  };
}

function withCycle(key = 'py'): CurriculumOutput {
  const c = good(key);
  c.prerequisites.push({ concept: `${key}-variables`, requires: `${key}-files` });
  return c;
}

const request = { topic: 'Python for analysing spreadsheets', currentLevel: '0', targetLevel: '2', notes: '' };

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('requesting a learning path', () => {
  it('needs AI to be configured', async () => {
    const user = await newUser();
    await expect(curriculumService.requestPath(ctx(), user, request, null)).rejects.toMatchObject({ code: 'ai_unavailable' });
  });

  it('validates input and the goal belongs to the user', async () => {
    const user = await newUser();
    const other = await newUser();
    const { factory } = scripted([]);
    await expect(curriculumService.requestPath(ctx(factory), user, { ...request, targetLevel: '0' }, null)).rejects.toMatchObject({ code: 'validation' });
    const goal = await db.insertInto('learning_goals').values({ user_id: other, title: 'Other goal', current_level: 0, target_level: 2 }).returning('id').executeTakeFirstOrThrow();
    await expect(curriculumService.requestPath(ctx(factory), user, { ...request, goalId: goal.id }, null)).rejects.toMatchObject({
      code: 'validation',
      fieldErrors: { goalId: expect.any(Array) },
    });
  });

  it('queues one generation at a time and de-duplicates double submits', async () => {
    const user = await newUser();
    const { factory } = scripted([]);
    const key = randomUUID();
    const first = await curriculumService.requestPath(ctx(factory), user, request, key);
    const again = await curriculumService.requestPath(ctx(factory), user, request, key).catch((e) => e);
    // A double submit with the same key hits the "already preparing" guard before enqueueing.
    expect(again).toMatchObject({ code: 'conflict' });
    const job = await curriculumService.getGeneration(ctx(factory), user, first.jobId);
    expect(job.status).toBe('queued');
    await curriculumService.cancelGeneration(ctx(factory), user, first.jobId);
    expect((await curriculumService.getGeneration(ctx(factory), user, first.jobId)).status).toBe('cancelled');
  });

  it('hides another user’s generation', async () => {
    const user = await newUser();
    const other = await newUser();
    const { factory } = scripted([]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    await expect(curriculumService.getGeneration(ctx(factory), other, jobId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(curriculumService.cancelGeneration(ctx(factory), other, jobId)).rejects.toMatchObject({ code: 'conflict' });
    await curriculumService.cancelGeneration(ctx(factory), user, jobId);
  });
});

describe('generating a learning path in the background', () => {
  it('creates a draft path with its concept graph and records AI usage', async () => {
    const user = await newUser();
    const { factory, calls } = scripted([good('gen1')]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    const result = await run(ctx(factory));
    expect(result).toMatchObject({ status: 'succeeded', jobId });
    expect(calls).toHaveLength(1);

    const job = await curriculumService.getGeneration(ctx(factory), user, jobId);
    expect(job).toMatchObject({ status: 'succeeded', progress: 100 });
    const pathId = (job.result_ref as { pathId: string }).pathId;
    const path = await curriculumService.getPath(ctx(), user, pathId);
    expect(path).toMatchObject({ status: 'draft', title: 'Python for data analysis', estimated_minutes: 75, model: 'claude-opus-5-5', prompt_id: 'curriculum' });
    expect(path.modules.map((m) => m.lessons.length)).toEqual([2, 1]);
    expect(path.modules[1]!.lessons[0]!.objectives[0]!.concepts[0]!.slug).toBe('gen1-files');

    const edges = await curriculum.listSubjectPrerequisiteEdges(db, null);
    expect(edges.length).toBeGreaterThanOrEqual(2);
    const ledger = await db.selectFrom('ai_requests').select(['feature', 'status']).where('user_id', '=', user).execute();
    expect(ledger).toEqual([{ feature: 'curriculum_generation', status: 'ok' }]);
  });

  it('repairs an inconsistent first draft in one extra round', async () => {
    const user = await newUser();
    const { factory, calls } = scripted([withCycle('gen2'), good('gen2')]);
    await curriculumService.requestPath(ctx(factory), user, request, null);
    expect((await run(ctx(factory))).status).toBe('succeeded');
    // The repair request carries the first answer and the list of problems.
    expect(calls.map((c) => c.messages)).toEqual([1, 3]);
  });

  it('fails visibly, without retrying, when the repair is still inconsistent', async () => {
    const user = await newUser();
    const { factory } = scripted([withCycle('gen3'), withCycle('gen3')]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    expect((await run(ctx(factory))).status).toBe('failed');
    const job = await curriculumService.getGeneration(ctx(factory), user, jobId);
    expect(job.error_message).toMatch(/couldn’t build a consistent learning path/);
    expect(await curriculumService.listPaths(ctx(), user)).toHaveLength(0);
  });

  it('retries a transient AI failure, then gives up after the last attempt', async () => {
    const user = await newUser();
    const { factory } = scripted([new AiError('overloaded', 'busy', true), new AiError('overloaded', 'busy', true)]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    expect((await run(ctx(factory))).status).toBe('retrying');
    const queued = await curriculumService.getGeneration(ctx(factory), user, jobId);
    expect(queued).toMatchObject({ status: 'queued', error_message: expect.stringMatching(/busy/) });
    await db.updateTable('generation_jobs').set({ run_at: new Date(Date.now() - 1000) }).where('id', '=', jobId).execute();
    expect((await run(ctx(factory))).status).toBe('failed');
  });

  it('stops before calling the AI when the monthly budget ran out after queueing', async () => {
    const user = await newUser();
    const { factory, calls } = scripted([good('gen4')]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    await asSystem(db, (tx) => ops.addQuotaUsage(tx, user, '2026-12-01', 10, 5));
    expect((await run(ctx(factory))).status).toBe('failed');
    expect(calls).toHaveLength(0);
    expect((await curriculumService.getGeneration(ctx(factory), user, jobId)).error_message).toMatch(/usage limit/);
  });

  it('keeps the shared concept graph acyclic when a new path disagrees with existing prerequisites', async () => {
    const user = await newUser();
    // First path: gen5-variables → gen5-loops → gen5-files.
    const first = scripted([good('gen5')]);
    await curriculumService.requestPath(ctx(first.factory), user, request, null);
    await run(ctx(first.factory));
    // Second path claims the opposite order, consistently within itself.
    const reversed = good('gen5');
    reversed.prerequisites = [{ concept: 'gen5-variables', requires: 'gen5-loops' }];
    reversed.modules = [
      {
        title: 'Reverse',
        summary: '',
        milestone: false,
        lessons: [
          { title: 'Loops', kind: 'lesson', est_minutes: 20, objectives: [{ statement: 'Use loops', bloom_level: 'apply', concepts: ['gen5-loops'] }] },
          { title: 'Variables', kind: 'lesson', est_minutes: 20, objectives: [{ statement: 'Use variables', bloom_level: 'apply', concepts: ['gen5-variables'] }] },
        ],
      },
    ];
    const second = scripted([reversed]);
    await curriculumService.requestPath(ctx(second.factory), user, request, null);
    expect((await run(ctx(second.factory))).status).toBe('succeeded');
    const ids = await db.selectFrom('concepts').select(['id', 'slug']).where('slug', 'in', ['gen5-variables', 'gen5-loops']).execute();
    const id = (slug: string) => ids.find((c) => c.slug === slug)!.id;
    const backwards = await db.selectFrom('concept_edges').select('kind').where('from_concept_id', '=', id('gen5-loops')).where('to_concept_id', '=', id('gen5-variables')).execute();
    expect(backwards).toEqual([]);
  });
});

describe('reviewing and accepting a draft', () => {
  async function draftFor(user: string, key: string) {
    const { factory } = scripted([good(key)]);
    const { jobId } = await curriculumService.requestPath(ctx(factory), user, request, null);
    await run(ctx(factory));
    return ((await curriculumService.getGeneration(ctx(factory), user, jobId)).result_ref as { pathId: string }).pathId;
  }

  it('lets the owner rename, reorder and remove items, keeping totals in sync', async () => {
    const user = await newUser();
    const pathId = await draftFor(user, 'edit1');
    let path = await curriculumService.getPath(ctx(), user, pathId);
    const [basics, data] = path.modules;
    await curriculumService.renameItem(ctx(), user, pathId, { type: 'module', id: basics!.id }, 'First steps');
    await curriculumService.moveItem(ctx(), user, pathId, { type: 'lesson', id: basics!.lessons[1]!.id }, -1);
    await curriculumService.removeLesson(ctx(), user, pathId, data!.lessons[0]!.id);
    path = await curriculumService.getPath(ctx(), user, pathId);
    expect(path.modules.map((m) => m.title)).toEqual(['First steps']);
    expect(path.modules[0]!.lessons.map((l) => l.title)).toEqual(['Loops', 'Variables']);
    expect(path.estimated_minutes).toBe(45);
    await expect(curriculumService.renameItem(ctx(), user, pathId, { type: 'lesson', id: path.modules[0]!.lessons[0]!.id }, '  ')).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('never removes the last lesson or module', async () => {
    const user = await newUser();
    const pathId = await draftFor(user, 'edit2');
    let path = await curriculumService.getPath(ctx(), user, pathId);
    await curriculumService.removeModule(ctx(), user, pathId, path.modules[1]!.id);
    path = await curriculumService.getPath(ctx(), user, pathId);
    await expect(curriculumService.removeModule(ctx(), user, pathId, path.modules[0]!.id)).rejects.toMatchObject({ code: 'conflict' });
    await curriculumService.removeLesson(ctx(), user, pathId, path.modules[0]!.lessons[0]!.id);
    path = await curriculumService.getPath(ctx(), user, pathId);
    await expect(curriculumService.removeLesson(ctx(), user, pathId, path.modules[0]!.lessons[0]!.id)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('accepting enrols the learner and locks the lesson plan', async () => {
    const user = await newUser();
    const pathId = await draftFor(user, 'edit3');
    await curriculumService.acceptPath(ctx(), user, pathId);
    const path = await curriculumService.getPath(ctx(), user, pathId);
    expect(path.status).toBe('active');
    expect(path.accepted_at).not.toBeNull();
    expect(await db.selectFrom('enrollments').select('status').where('user_id', '=', user).where('path_id', '=', pathId).executeTakeFirst()).toEqual({ status: 'active' });
    await expect(curriculumService.removeLesson(ctx(), user, pathId, path.modules[0]!.lessons[0]!.id)).rejects.toMatchObject({ code: 'conflict' });
    await expect(curriculumService.acceptPath(ctx(), user, pathId)).rejects.toMatchObject({ code: 'conflict' });
    await curriculumService.archivePath(ctx(), user, pathId);
    expect((await curriculumService.getPath(ctx(), user, pathId)).status).toBe('archived');
  });

  it('treats another learner’s path as not found', async () => {
    const owner = await newUser();
    const other = await newUser();
    const pathId = await draftFor(owner, 'edit4');
    await expect(curriculumService.getPath(ctx(), other, pathId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(curriculumService.acceptPath(ctx(), other, pathId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(curriculumService.deletePath(ctx(), other, pathId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(curriculumService.getPath(ctx(), owner, 'not-a-uuid')).rejects.toMatchObject({ code: 'not_found' });
    await curriculumService.deletePath(ctx(), owner, pathId);
    await expect(curriculumService.getPath(ctx(), owner, pathId)).rejects.toMatchObject({ code: 'not_found' });
  });
});

