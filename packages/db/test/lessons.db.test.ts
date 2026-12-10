import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, curriculum, jobs, lessons, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let pathId: string;
let lessonId: string;
let secondLessonId: string;

async function newJob(userId: string, target: string, key: string) {
  return asSystem(db, (tx) => jobs.enqueueJob(tx, { userId, kind: 'lesson.generate', payload: { lessonId: target }, idempotencyKey: key, targetId: target }));
}

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  pathId = await asSystem(db, (tx) =>
    curriculum.insertPath(tx, {
      ownerId: alice,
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
    }),
  );
  const rows = await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).orderBy('position').execute();
  lessonId = rows[0]!.id;
  secondLessonId = rows[1]!.id;
});
afterAll(() => db.destroy());

describe('lesson versions', () => {
  it('numbers versions per lesson, reuses the version on a job retry, and sets the current version when ready', async () => {
    const job1 = await newJob(alice, lessonId, `lesson:${lessonId}:1`);
    const v1 = await asSystem(db, (tx) => lessons.startVersion(tx, { lessonId, pathId, jobId: job1.id, adjustment: null, promptId: 'lesson', promptVersion: 1 }));
    await asSystem(db, (tx) => lessons.writePartial(tx, v1, '## Part'));
    // A retry of the same job resets the same version instead of creating another.
    const again = await asSystem(db, (tx) => lessons.startVersion(tx, { lessonId, pathId, jobId: job1.id, adjustment: null, promptId: 'lesson', promptVersion: 1 }));
    expect(again).toBe(v1);
    expect((await asSystem(db, (tx) => lessons.getVersion(tx, v1)))?.content_md).toBe('');

    expect(await asSystem(db, (tx) => lessons.finishVersion(tx, v1, '## Full lesson', 'claude-opus-5-5'))).toBe(true);
    const lesson = await db.selectFrom('lessons').select('current_version_id').where('id', '=', lessonId).executeTakeFirstOrThrow();
    expect(lesson.current_version_id).toBe(v1);

    const job2 = await newJob(alice, lessonId, `lesson:${lessonId}:2`);
    const v2 = await asSystem(db, (tx) => lessons.startVersion(tx, { lessonId, pathId, jobId: job2.id, adjustment: 'simpler', promptId: 'lesson', promptVersion: 1 }));
    const latest = await asSystem(db, (tx) => lessons.latestVersion(tx, lessonId));
    expect(latest?.id).toBe(v2);
    expect(latest?.version).toBe(2);
    // The previous version stays current until the new one is ready.
    const still = await db.selectFrom('lessons').select('current_version_id').where('id', '=', lessonId).executeTakeFirstOrThrow();
    expect(still.current_version_id).toBe(v1);
    await asSystem(db, (tx) => lessons.failVersion(tx, v2));
    expect((await asSystem(db, (tx) => lessons.getVersion(tx, v2)))?.status).toBe('failed');
  });

  it('never changes a ready version', async () => {
    const v = await asSystem(db, (tx) => lessons.latestVersion(tx, lessonId));
    const ready = await db.selectFrom('lesson_versions').select('id').where('lesson_id', '=', lessonId).where('status', '=', 'ready').executeTakeFirstOrThrow();
    expect(v).toBeTruthy();
    await expect(asSystem(db, (tx) => tx.updateTable('lesson_versions').set({ content_md: 'tampered' }).where('id', '=', ready.id).execute())).rejects.toThrow(
      /cannot be changed/,
    );
  });

  it('is readable by the path owner only, and never writable by learners', async () => {
    const own = await asUser(db, alice, (tx) => tx.selectFrom('lesson_versions').select('id').where('lesson_id', '=', lessonId).execute());
    expect(own.length).toBeGreaterThan(0);
    const other = await asUser(db, bob, (tx) => tx.selectFrom('lesson_versions').select('id').where('lesson_id', '=', lessonId).execute());
    expect(other).toHaveLength(0);
    await expect(
      asUser(db, alice, (tx) => tx.insertInto('lesson_versions').values({ lesson_id: lessonId, path_id: pathId, version: 99, content_md: 'x' }).execute()),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('lessons').set({ current_version_id: null }).where('id', '=', lessonId).execute())).rejects.toThrow(
      /permission denied/,
    );
  });

  it('lets a learner find the latest job for a lesson without seeing its payload', async () => {
    const job = await asUser(db, alice, (tx) => jobs.latestJobForTarget(tx, alice, 'lesson.generate', lessonId));
    expect(job?.target_id).toBe(lessonId);
    await expect(asUser(db, alice, (tx) => tx.selectFrom('generation_jobs').select('payload').execute())).rejects.toThrow(/permission denied/);
    expect(await asUser(db, bob, (tx) => jobs.latestJobForTarget(tx, bob, 'lesson.generate', lessonId))).toBeUndefined();
  });
});

describe('lesson progress', () => {
  it('records time and position, caps time, and marks completion once', async () => {
    await asUser(db, alice, (tx) => lessons.recordActivity(tx, { userId: alice, lessonId, pathId, addSeconds: 30, position: 0.25 }));
    await asUser(db, alice, (tx) => lessons.recordActivity(tx, { userId: alice, lessonId, pathId, addSeconds: 30, position: null }));
    let p = await asUser(db, alice, (tx) => lessons.getProgress(tx, alice, lessonId));
    expect(p).toMatchObject({ status: 'in_progress', time_spent_sec: 60, last_position: 0.25 });

    await asUser(db, alice, (tx) => lessons.setCompleted(tx, { userId: alice, lessonId, pathId, completed: true }));
    p = await asUser(db, alice, (tx) => lessons.getProgress(tx, alice, lessonId));
    const firstCompleted = p?.completed_at;
    expect(p?.status).toBe('completed');
    await asUser(db, alice, (tx) => lessons.setCompleted(tx, { userId: alice, lessonId, pathId, completed: true }));
    p = await asUser(db, alice, (tx) => lessons.getProgress(tx, alice, lessonId));
    expect(p?.completed_at).toEqual(firstCompleted);

    await asUser(db, alice, (tx) => lessons.setCompleted(tx, { userId: alice, lessonId: secondLessonId, pathId, completed: false }));
    const counts = await asUser(db, alice, (tx) => lessons.progressCounts(tx, alice));
    expect(counts.find((c) => c.path_id === pathId)?.completed).toBe(1);
  });

  it('cannot be written for someone else or for a lesson in a path you cannot see', async () => {
    await expect(asUser(db, bob, (tx) => lessons.recordActivity(tx, { userId: bob, lessonId, pathId, addSeconds: 10, position: 0 }))).rejects.toThrow(
      /row-level security/,
    );
    await expect(asUser(db, bob, (tx) => lessons.recordActivity(tx, { userId: alice, lessonId, pathId, addSeconds: 10, position: 0 }))).rejects.toThrow(
      /row-level security/,
    );
    expect(await asUser(db, bob, (tx) => lessons.getProgress(tx, alice, lessonId))).toBeUndefined();
  });

  it('rejects out-of-range positions', async () => {
    await expect(asUser(db, alice, (tx) => lessons.recordActivity(tx, { userId: alice, lessonId, pathId, addSeconds: 0, position: 2 }))).rejects.toThrow(
      /check constraint/,
    );
  });
});

describe('reading preferences', () => {
  it('can be updated by the owner', async () => {
    await asUser(db, alice, (tx) =>
      tx.updateTable('learning_preferences').set({ reading_font: 'serif', reading_width: 'narrow', reading_spacing: 'relaxed' }).where('user_id', '=', alice).execute(),
    );
    const row = await db.selectFrom('learning_preferences').select(['reading_font', 'reading_width', 'reading_spacing']).where('user_id', '=', alice).executeTakeFirst();
    expect(row).toEqual({ reading_font: 'serif', reading_width: 'narrow', reading_spacing: 'relaxed' });
  });
});
