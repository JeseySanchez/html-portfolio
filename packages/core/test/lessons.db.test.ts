import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type TextModel } from '@lumen/ai';
import { asSystem, createDb, curriculum, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { lessonsService, ServiceError, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

let db: Db;
const now = new Date('2026-12-12T12:00:00Z');

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

const LESSON = `# Mean and median\n\n## Why it matters\n\n${'The mean adds every value and divides by how many there are. '.repeat(20)}\n\n> [!TIP]\n> Sort first.`;

/** Test-only streaming TextModel double (D-014). Each script entry is a lesson text or an error. */
function scripted(outputs: (string | AiError)[], onChunk?: (index: number) => Promise<void>) {
  const requests: string[] = [];
  const factory = (observer: AiObserver): TextModel => ({
    provider: 'test',
    async generateStructured() {
      throw new Error('not used');
    },
    async *streamText(req) {
      const next = outputs.shift();
      if (next === undefined) throw new Error('scripted model ran out of outputs');
      requests.push(req.payload.messages[0]!.content);
      if (next instanceof AiError) throw next;
      const chunks = next.match(/[\s\S]{1,60}/g) ?? [];
      for (const [i, chunk] of chunks.entries()) {
        yield chunk;
        await onChunk?.(i);
      }
      await observer({
        feature: req.feature,
        provider: 'test',
        model: 'claude-opus-5-5',
        promptId: req.promptId,
        promptVersion: req.promptVersion,
        usage: { inputTokens: 1500, outputTokens: 3000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        costUsd: 0.07,
        latencyMs: 5,
        stopReason: 'end_turn',
        status: 'ok',
        errorCode: null,
      });
    },
  });
  return { factory, requests };
}

const ctx = (createTextModel: ServiceContext['createTextModel'] = null): ServiceContext => ({ db, createTextModel, now: () => now });
const run = (c: ServiceContext) => runNextJob(c, { workerId: `test-${randomUUID()}`, handlers: JOB_HANDLERS, retryBaseMs: 10 });

async function activePath(owner: string, status: 'active' | 'draft' = 'active') {
  const pathId = await asSystem(db, async (tx) => {
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
      subjectId: null,
      goalId: null,
      title: 'Statistics basics',
      description: null,
      levelFrom: 0,
      levelTo: 2,
      estimatedMinutes: 40,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        {
          title: 'Describing data',
          summary: null,
          milestone: false,
          lessons: [
            { title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [] }] },
            { title: 'Spread', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a variance', bloomLevel: 'apply', conceptIds: [] }] },
          ],
        },
      ],
    });
    if (status === 'active') {
      await curriculum.setPathStatus(tx, id, 'active', now);
      await curriculum.enroll(tx, owner, id, null);
    }
    return id;
  });
  const lessons = await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).orderBy('position').execute();
  return { pathId, first: lessons[0]!.id, second: lessons[1]!.id };
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('writing a lesson', () => {
  it('streams partial text the learner can see, then publishes a ready version', async () => {
    const user = await newUser();
    const { first, second } = await activePath(user);
    const seen: string[] = [];
    const model = scripted([LESSON], async (i) => {
      // Partial text is saved at most every 900 ms; pause once so a save happens mid-stream.
      if (i === 2) await new Promise((r) => setTimeout(r, 950));
      if (i === 4) {
        const live = await lessonsService.getLessonLive(ctx(), user, first);
        seen.push(live.state === 'generating' ? live.content : live.state);
      }
    });
    const c = ctx(model.factory);

    const before = await lessonsService.getLesson(c, user, first);
    expect(before.live).toEqual({ state: 'none' });
    expect(before.next?.id).toBe(second);

    const { jobId, created } = await lessonsService.requestLesson(c, user, first);
    expect(created).toBe(true);
    // A second request while the first is open joins it.
    expect((await lessonsService.requestLesson(c, user, first)).jobId).toBe(jobId);
    expect((await lessonsService.getLessonLive(c, user, first)).state).toBe('queued');

    expect((await run(c)).status).toBe('succeeded');
    // Mid-stream, the learner saw the start of the lesson (title heading already removed).
    expect(seen[0]).toMatch(/^## Why it matters/);
    expect(seen[0]!.length).toBeLessThan(LESSON.length);
    expect(model.requests[0]).toContain('Mean and median');
    const after = await lessonsService.getLesson(c, user, first);
    expect(after.live.state).toBe('ready');
    expect(after.content?.version).toBe(1);
    expect(after.content?.markdown.startsWith('## Why it matters')).toBe(true);

    // Opening again does not write it twice.
    expect(await lessonsService.requestLesson(c, user, first)).toEqual({ jobId: null, created: false });
    const ledger = await db.selectFrom('ai_requests').select(['feature']).where('user_id', '=', user).execute();
    expect(ledger.map((r) => r.feature)).toEqual(['lesson_generation']);
  });

  it('rewrites with an adjustment as a new version, keeping the old one readable meanwhile', async () => {
    const user = await newUser();
    const { first } = await activePath(user);
    const model = scripted([LESSON, `## Simpler\n\n${'Small steps. '.repeat(100)}`]);
    const c = ctx(model.factory);
    await lessonsService.requestLesson(c, user, first);
    await run(c);
    await expect(lessonsService.requestLesson(c, user, first, 'louder')).rejects.toThrow(ServiceError);
    await lessonsService.requestLesson(c, user, first, 'simpler');
    const during = await lessonsService.getLesson(c, user, first);
    expect(during.content?.version).toBe(1);
    expect(during.live.state).toBe('queued');
    await run(c);
    expect(model.requests[1]).toContain('too hard');
    const after = await lessonsService.getLesson(c, user, first);
    expect(after.content).toMatchObject({ version: 2, adjustment: 'simpler' });
  });

  it('retries a busy AI service, then fails with a safe message and lets the learner try again', async () => {
    const user = await newUser();
    const { first } = await activePath(user);
    const busy = () => new AiError('overloaded', 'provider said 529 with internal detail', true);
    const model = scripted([busy(), busy(), busy(), LESSON]);
    const c = ctx(model.factory);
    const { jobId } = await lessonsService.requestLesson(c, user, first);
    for (let i = 0; i < 3; i++) {
      await db.updateTable('generation_jobs').set({ run_at: new Date(0) }).where('id', '=', jobId!).execute();
      await run(c);
    }
    const live = await lessonsService.getLessonLive(c, user, first);
    expect(live.state).toBe('failed');
    expect(live.state === 'failed' && live.message).not.toContain('529');
    const versions = await db.selectFrom('lesson_versions').select(['status']).where('lesson_id', '=', first).execute();
    expect(versions).toEqual([{ status: 'failed' }]);

    const retry = await lessonsService.requestLesson(c, user, first);
    expect(retry.jobId).not.toBe(jobId);
    await run(c);
    expect((await lessonsService.getLesson(c, user, first)).content?.version).toBe(2);
  });

  it('rejects too-short output instead of publishing it', async () => {
    const user = await newUser();
    const { first } = await activePath(user);
    const c = ctx(scripted(['## Hi\n\nToo short.', 'Still short.', 'Nope.']).factory);
    const { jobId } = await lessonsService.requestLesson(c, user, first);
    for (let i = 0; i < 3; i++) {
      await db.updateTable('generation_jobs').set({ run_at: new Date(0) }).where('id', '=', jobId!).execute();
      await run(c);
    }
    const lesson = await lessonsService.getLesson(c, user, first);
    expect(lesson.content).toBeNull();
    expect(lesson.live).toMatchObject({ state: 'failed', message: expect.stringContaining('too short') });
  });

  it('hides lessons from other learners and keeps draft lessons closed', async () => {
    const owner = await newUser();
    const stranger = await newUser();
    const { first } = await activePath(owner);
    await expect(lessonsService.getLesson(ctx(), stranger, first)).rejects.toMatchObject({ code: 'not_found' });
    await expect(lessonsService.getLessonLive(ctx(), stranger, first)).rejects.toMatchObject({ code: 'not_found' });
    await expect(lessonsService.requestLesson(ctx(), stranger, first)).rejects.toMatchObject({ code: 'not_found' });
    await expect(lessonsService.getLesson(ctx(), owner, 'not-a-uuid')).rejects.toMatchObject({ code: 'not_found' });

    const draft = await activePath(owner, 'draft');
    await expect(lessonsService.getLesson(ctx(), owner, draft.first)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('needs AI to be configured', async () => {
    const user = await newUser();
    const { first } = await activePath(user);
    await expect(lessonsService.requestLesson(ctx(), user, first)).rejects.toMatchObject({ code: 'ai_unavailable' });
  });
});

describe('writing the next lesson ahead', () => {
  it('starts the next lesson once the learner reads this one, only once, and shares the job with opening it', async () => {
    const user = await newUser();
    const { first, second } = await activePath(user);
    const model = scripted([LESSON, LESSON]);
    const c = ctx(model.factory);
    const jobsFor = (lessonId: string) => db.selectFrom('generation_jobs').select(['id', 'status', 'payload']).where('target_id', '=', lessonId).execute();

    // Reading a lesson that isn't written yet starts nothing.
    await lessonsService.recordActivity(c, user, first, { seconds: 30, position: null });
    expect(await jobsFor(second)).toEqual([]);

    await lessonsService.requestLesson(c, user, first);
    expect((await run(c)).status).toBe('succeeded');

    // Opening it (a beat with no reading time) or a short glance starts nothing.
    await lessonsService.recordActivity(c, user, first, { seconds: 0, position: null });
    await lessonsService.recordActivity(c, user, first, { seconds: 10, position: null });
    expect(await jobsFor(second)).toEqual([]);
    // Without AI configured, reading still counts and nothing is started.
    await lessonsService.recordActivity(ctx(), user, first, { seconds: 30, position: null });
    expect(await jobsFor(second)).toEqual([]);

    // Half a minute of reading writes the next one; later beats don't start another.
    await lessonsService.recordActivity(c, user, first, { seconds: 30, position: 0.2 });
    await lessonsService.recordActivity(c, user, first, { seconds: 30, position: 0.5 });
    const ahead = await jobsFor(second);
    expect(ahead).toEqual([expect.objectContaining({ status: 'queued', payload: { lessonId: second, adjustment: null, prewrite: true } })]);
    // Opening the next lesson meanwhile joins that job.
    expect(await lessonsService.requestLesson(c, user, second)).toEqual({ jobId: ahead[0]!.id, created: false });

    expect((await run(c)).status).toBe('succeeded');
    const next = await lessonsService.getLesson(c, user, second);
    expect(next.content?.version).toBe(1);
    expect(model.requests[1]).toContain('Spread');
    // The last lesson has nothing after it.
    await lessonsService.recordActivity(c, user, second, { seconds: 30, position: null });
    expect(await db.selectFrom('generation_jobs').select('id').where('user_id', '=', user).execute()).toHaveLength(2);
  });

  it('does not write ahead past the lesson rate limit', async () => {
    const user = await newUser();
    const { first, second } = await activePath(user);
    const c = ctx(scripted([LESSON]).factory);
    await lessonsService.requestLesson(c, user, first);
    expect((await run(c)).status).toBe('succeeded');
    await db.updateTable('rate_limit_buckets').set({ tokens: 0, refilled_at: new Date() }).where('user_id', '=', user).where('action', '=', 'ai_lesson').execute();
    await lessonsService.recordActivity(c, user, first, { seconds: 30, position: null });
    expect(await db.selectFrom('generation_jobs').select('id').where('target_id', '=', second).execute()).toEqual([]);
  });
});

describe('progress', () => {
  it('records reading time, completes lessons, and completes the enrolment when every lesson is done', async () => {
    const user = await newUser();
    const { pathId, first, second } = await activePath(user);
    await lessonsService.recordActivity(ctx(), user, first, { seconds: 30, position: 0.4 });
    await expect(lessonsService.recordActivity(ctx(), user, first, { seconds: 999, position: 0.4 })).rejects.toMatchObject({ code: 'validation' });

    const r1 = await lessonsService.setLessonCompleted(ctx(), user, first, true);
    expect(r1).toEqual({ next: { id: second, title: 'Spread' }, pathCompleted: false });
    const r2 = await lessonsService.setLessonCompleted(ctx(), user, second, true);
    expect(r2.pathCompleted).toBe(true);
    const enrolment = await db.selectFrom('enrollments').select('status').where('user_id', '=', user).where('path_id', '=', pathId).executeTakeFirstOrThrow();
    expect(enrolment.status).toBe('completed');

    await lessonsService.setLessonCompleted(ctx(), user, second, false);
    const reopened = await db.selectFrom('enrollments').select('status').where('user_id', '=', user).where('path_id', '=', pathId).executeTakeFirstOrThrow();
    expect(reopened.status).toBe('active');

    const next = await lessonsService.nextLessons(ctx(), user, [pathId]);
    expect(next.get(pathId)).toMatchObject({ lessonId: second, completedCount: 1, total: 2 });
    const view = await lessonsService.getLesson(ctx(), user, first);
    expect(view.progress).toMatchObject({ status: 'completed', time_spent_sec: 30 });
    expect(view.position).toMatchObject({ index: 0, total: 2, completedCount: 1 });
  });

  it('saves reading preferences', async () => {
    const user = await newUser();
    const { first } = await activePath(user);
    await lessonsService.updateReadingPreferences(ctx(), user, { readingFont: 'serif', readingWidth: 'wide', readingSpacing: 'relaxed', fontScale: '1.1' });
    const view = await lessonsService.getLesson(ctx(), user, first);
    expect(view.reading).toEqual({ font: 'serif', width: 'wide', spacing: 'relaxed', fontScale: 1.1 });
  });
});
