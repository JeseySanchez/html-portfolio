import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, curriculum, jobs, type Db } from '../src';

type NewPathInput = curriculum.NewPathInput;
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let subjectId: string;
let alicePath: string;

function samplePath(ownerId: string, conceptIds: string[]): NewPathInput {
  return {
    ownerId,
    subjectId,
    goalId: null,
    title: 'Python for data analysis',
    description: 'From zero to analysing real data.',
    levelFrom: 0,
    levelTo: 3,
    estimatedMinutes: 75,
    generationJobId: null,
    promptId: 'curriculum',
    promptVersion: 1,
    model: 'claude-opus-5-5',
    prerequisiteConceptIds: [],
    modules: [
      {
        title: 'Foundations',
        summary: null,
        milestone: false,
        lessons: [
          { title: 'Variables', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Assign and read variables', bloomLevel: 'apply', conceptIds: conceptIds.slice(0, 1) }] },
          { title: 'Conditionals', kind: 'lesson', estMinutes: 25, objectives: [{ statement: 'Branch with if/else', bloomLevel: 'apply', conceptIds: conceptIds.slice(1, 2) }] },
        ],
      },
      {
        title: 'Practice',
        summary: 'Put it together.',
        milestone: true,
        lessons: [{ title: 'Mini project', kind: 'exercise', estMinutes: 30, objectives: [{ statement: 'Write a small script', bloomLevel: 'create', conceptIds }] }],
      },
    ],
  };
}

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  subjectId = (await db.selectFrom('subjects').select('id').where('slug', '=', 'programming').executeTakeFirstOrThrow()).id;
  alicePath = await asSystem(db, async (tx) => {
    const ids = await curriculum.upsertConcepts(tx, subjectId, [
      { slug: 'test-variables', name: 'Variables', summary: null, difficulty: 1 },
      { slug: 'test-conditionals', name: 'Conditionals', summary: null, difficulty: 2 },
    ]);
    return curriculum.insertPath(tx, samplePath(alice, [ids.get('test-variables')!, ids.get('test-conditionals')!]));
  });
});
afterAll(() => db.destroy());

describe('concept catalogue', () => {
  it('de-duplicates concepts by subject and slug and keeps the first definition', async () => {
    const first = await asSystem(db, (tx) => curriculum.upsertConcepts(tx, subjectId, [{ slug: 'test-dedupe', name: 'Original', summary: null, difficulty: 2 }]));
    const second = await asSystem(db, (tx) => curriculum.upsertConcepts(tx, subjectId, [{ slug: 'test-dedupe', name: 'Rewritten', summary: null, difficulty: 2 }]));
    expect(second.get('test-dedupe')).toBe(first.get('test-dedupe'));
    const row = await db.selectFrom('concepts').select('name').where('id', '=', first.get('test-dedupe')!).executeTakeFirstOrThrow();
    expect(row.name).toBe('Original');
  });

  it('de-duplicates concepts without a subject too', async () => {
    const a = await asSystem(db, (tx) => curriculum.upsertConcepts(tx, null, [{ slug: 'test-orphan', name: 'Orphan', summary: null, difficulty: 1 }]));
    const b = await asSystem(db, (tx) => curriculum.upsertConcepts(tx, null, [{ slug: 'test-orphan', name: 'Orphan 2', summary: null, difficulty: 1 }]));
    expect(a.get('test-orphan')).toBe(b.get('test-orphan'));
  });

  it('is readable but not writable by learners', async () => {
    const rows = await asUser(db, bob, (tx) => tx.selectFrom('concepts').select('slug').where('slug', '=', 'test-variables').execute());
    expect(rows).toHaveLength(1);
    await expect(
      asUser(db, bob, (tx) => tx.insertInto('concepts').values({ subject_id: subjectId, slug: 'test-injected', name: 'x', summary: null }).execute()),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, bob, (tx) => tx.updateTable('concepts').set({ name: 'x' }).execute())).rejects.toThrow(/permission denied/);
  });
});

describe('learning path isolation', () => {
  it('only the owner can read a path and its tree', async () => {
    const own = await asUser(db, alice, (tx) => curriculum.getPathTree(tx, alicePath));
    expect(own?.modules).toHaveLength(2);
    expect(own?.modules[0]?.lessons.map((l) => l.title)).toEqual(['Variables', 'Conditionals']);
    expect(own?.modules[1]?.lessons[0]?.objectives[0]?.concepts).toHaveLength(2);

    expect(await asUser(db, bob, (tx) => curriculum.getPathTree(tx, alicePath))).toBeNull();
    for (const table of ['modules', 'lessons', 'learning_objectives'] as const) {
      const rows = await asUser(db, bob, (tx) => tx.selectFrom(table).select('id').where('path_id', '=', alicePath).execute());
      expect(rows, table).toHaveLength(0);
    }
    const oc = await asUser(db, bob, (tx) => tx.selectFrom('objective_concepts').select('objective_id').execute());
    expect(oc).toHaveLength(0);
  });

  it('a non-owner cannot rename, delete or edit the tree of a path', async () => {
    expect(await asUser(db, bob, (tx) => curriculum.updatePathText(tx, alicePath, { title: 'hijacked' }))).toBe(false);
    expect(await asUser(db, bob, (tx) => curriculum.deletePath(tx, alicePath))).toBe(false);
    const lesson = await db.selectFrom('lessons').select('id').where('path_id', '=', alicePath).executeTakeFirstOrThrow();
    expect(await asUser(db, bob, (tx) => curriculum.renameLesson(tx, lesson.id, 'hijacked'))).toBe(false);
    expect(await asUser(db, bob, (tx) => curriculum.deleteLesson(tx, lesson.id))).toBe(false);
  });

  it('learners cannot create paths or tree rows directly', async () => {
    await expect(
      asUser(db, alice, (tx) => tx.insertInto('learning_paths').values({ owner_id: alice, title: 'Self-made' }).execute()),
    ).rejects.toThrow(/permission denied/);
    const mod = await db.selectFrom('modules').select('id').where('path_id', '=', alicePath).executeTakeFirstOrThrow();
    await expect(
      asUser(db, alice, (tx) => tx.insertInto('lessons').values({ module_id: mod.id, path_id: alicePath, position: 9, title: 'x' }).execute()),
    ).rejects.toThrow(/permission denied/);
  });

  it('a lesson cannot point at a module from another path (composite key)', async () => {
    const other = await asSystem(db, (tx) => curriculum.insertPath(tx, { ...samplePath(bob, []), modules: [] }));
    const mod = await db.selectFrom('modules').select('id').where('path_id', '=', alicePath).executeTakeFirstOrThrow();
    await expect(
      db.insertInto('lessons').values({ module_id: mod.id, path_id: other, position: 99, title: 'mismatch' }).execute(),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('draft editing', () => {
  it('owners can rename, reorder and delete in a draft', async () => {
    const path = await asSystem(db, (tx) => curriculum.insertPath(tx, samplePath(alice, [])));
    const tree = (await asUser(db, alice, (tx) => curriculum.getPathTree(tx, path)))!;
    const [m0, m1] = tree.modules;
    await asUser(db, alice, async (tx) => {
      expect(await curriculum.moveModule(tx, m1!.id, -1)).toBe(true);
      expect(await curriculum.moveLesson(tx, m0!.lessons[1]!.id, -1)).toBe(true);
      expect(await curriculum.renameModule(tx, m0!.id, 'Getting started')).toBe(true);
    });
    const after = (await asUser(db, alice, (tx) => curriculum.getPathTree(tx, path)))!;
    expect(after.modules.map((m) => m.title)).toEqual(['Practice', 'Getting started']);
    expect(after.modules[1]!.lessons.map((l) => l.title)).toEqual(['Conditionals', 'Variables']);
    expect(await asUser(db, alice, (tx) => curriculum.moveModule(tx, after.modules[0]!.id, -1))).toBe(false);
  });

  it('locks the tree once a path is accepted, and an accepted path cannot return to draft', async () => {
    const path = await asSystem(db, (tx) => curriculum.insertPath(tx, samplePath(alice, [])));
    await asUser(db, alice, (tx) => curriculum.setPathStatus(tx, path, 'active', new Date()));
    const lesson = await db.selectFrom('lessons').select('id').where('path_id', '=', path).executeTakeFirstOrThrow();
    expect(await asUser(db, alice, (tx) => curriculum.renameLesson(tx, lesson.id, 'changed'))).toBe(false);
    expect(await asUser(db, alice, (tx) => curriculum.deleteLesson(tx, lesson.id))).toBe(false);
    await expect(asUser(db, alice, (tx) => curriculum.setPathStatus(tx, path, 'draft'))).rejects.toThrow(/cannot return to draft/);
    // Renaming the path itself is still allowed.
    expect(await asUser(db, alice, (tx) => curriculum.updatePathText(tx, path, { title: 'My Python path' }))).toBe(true);
  });

  it('enrolment is allowed only into a visible path', async () => {
    await asUser(db, alice, (tx) => curriculum.enroll(tx, alice, alicePath, null));
    expect(await asUser(db, alice, (tx) => curriculum.getEnrollment(tx, alice, alicePath))).toBeTruthy();
    await expect(asUser(db, bob, (tx) => curriculum.enroll(tx, bob, alicePath, null))).rejects.toThrow(/row-level security/);
  });
});

describe('job queue', () => {
  it('lets a user read only the public columns of their own jobs', async () => {
    const { id } = await asSystem(db, (tx) => jobs.enqueueJob(tx, { userId: alice, kind: 'test.visible', payload: { secret: 1 } }));
    expect((await asUser(db, alice, (tx) => jobs.getJob(tx, id)))?.status).toBe('queued');
    expect(await asUser(db, bob, (tx) => jobs.getJob(tx, id))).toBeUndefined();
    await expect(asUser(db, alice, (tx) => tx.selectFrom('generation_jobs').select('payload').execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.selectFrom('generation_jobs').select('last_error').execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('generation_jobs').set({ status: 'succeeded' }).execute())).rejects.toThrow(/permission denied/);
  });

  it('de-duplicates by idempotency key', async () => {
    const a = await jobs.enqueueJob(db, { userId: alice, kind: 'test.idem', payload: {}, idempotencyKey: 'k1' });
    const b = await jobs.enqueueJob(db, { userId: alice, kind: 'test.idem', payload: {}, idempotencyKey: 'k1' });
    expect(b).toEqual({ id: a.id, created: false });
  });

  it('hands each job to exactly one of many concurrent workers', async () => {
    const kind = 'test.concurrent';
    const ids = new Set<string>();
    for (let i = 0; i < 5; i++) ids.add((await jobs.enqueueJob(db, { userId: alice, kind, payload: { i } })).id);
    const claims = await Promise.all(Array.from({ length: 12 }, (_, i) => jobs.claimNextJob(db, { workerId: `w${i}`, kinds: [kind], lockTimeoutSeconds: 60 })));
    const claimed = claims.filter((c) => c !== null).map((c) => c.id);
    expect(claimed.sort()).toEqual([...ids].sort());
    expect(await jobs.claimNextJob(db, { workerId: 'late', kinds: [kind], lockTimeoutSeconds: 60 })).toBeNull();
  });

  it('retries with a delay, then fails for good after max attempts', async () => {
    const kind = 'test.retry';
    const { id } = await jobs.enqueueJob(db, { userId: alice, kind, payload: {}, maxAttempts: 2 });
    const first = await jobs.claimNextJob(db, { workerId: 'w', kinds: [kind], lockTimeoutSeconds: 60 });
    expect(first?.attempts).toBe(1);
    expect(await jobs.failJob(db, id, 'w', { userMessage: 'busy', internalError: 'overloaded', retryable: true, retryDelayMs: 60_000 })).toBe('retrying');
    // Not claimable until the delay has passed.
    expect(await jobs.claimNextJob(db, { workerId: 'w', kinds: [kind], lockTimeoutSeconds: 60 })).toBeNull();
    await db.updateTable('generation_jobs').set({ run_at: new Date(Date.now() - 1000) }).where('id', '=', id).execute();
    const second = await jobs.claimNextJob(db, { workerId: 'w', kinds: [kind], lockTimeoutSeconds: 60 });
    expect(second?.attempts).toBe(2);
    expect(await jobs.failJob(db, id, 'w', { userMessage: 'busy', internalError: 'overloaded', retryable: true, retryDelayMs: 0 })).toBe('failed');
    const row = await db.selectFrom('generation_jobs').select(['status', 'error_message', 'finished_at']).where('id', '=', id).executeTakeFirstOrThrow();
    expect(row.status).toBe('failed');
    expect(row.error_message).toBe('busy');
    expect(row.finished_at).not.toBeNull();
  });

  it('reclaims a job from a worker that stopped responding, and ignores the stale worker afterwards', async () => {
    const kind = 'test.stale';
    const { id } = await jobs.enqueueJob(db, { userId: alice, kind, payload: {} });
    await jobs.claimNextJob(db, { workerId: 'dead', kinds: [kind], lockTimeoutSeconds: 60 });
    expect(await jobs.claimNextJob(db, { workerId: 'alive', kinds: [kind], lockTimeoutSeconds: 60 })).toBeNull();
    await sql`update public.generation_jobs set locked_at = now() - interval '2 minutes' where id = ${id}`.execute(db);
    const reclaimed = await jobs.claimNextJob(db, { workerId: 'alive', kinds: [kind], lockTimeoutSeconds: 60 });
    expect(reclaimed?.id).toBe(id);
    expect(await jobs.completeJob(db, id, 'dead', { stale: true })).toBe(false);
    expect(await jobs.reportProgress(db, id, 'dead', 50, 'x')).toBe(false);
    expect(await jobs.completeJob(db, id, 'alive', { ok: true })).toBe(true);
    const row = await db.selectFrom('generation_jobs').select(['status', 'result_ref']).where('id', '=', id).executeTakeFirstOrThrow();
    expect(row).toEqual({ status: 'succeeded', result_ref: { ok: true } });
  });

  it('cancels only queued jobs that belong to the user', async () => {
    const { id } = await jobs.enqueueJob(db, { userId: alice, kind: 'test.cancel', payload: {} });
    expect(await jobs.cancelQueuedJob(db, id, bob)).toBe(false);
    expect(await jobs.cancelQueuedJob(db, id, alice)).toBe(true);
    expect(await jobs.claimNextJob(db, { workerId: 'w', kinds: ['test.cancel'], lockTimeoutSeconds: 60 })).toBeNull();
  });
});
