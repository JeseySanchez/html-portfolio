import { randomUUID } from 'node:crypto';
import { asSystem, asUser, createDb, curriculum, learner, lessons, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { nextMovesService, ServiceError, type ServiceContext } from '../src';

let db: Db;
// lesson_progress.completed_at is set by the database clock, so the service clock is real time.
const clock = new Date();
const ctx = (): ServiceContext => ({ db, createTextModel: null, now: () => clock });

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

/** A started path: module "Basics" teaches for loops, module "More loops" teaches while loops, which builds on them. */
async function loopsPath(owner: string) {
  const tag = randomUUID().slice(0, 8);
  const [forLoops, whileLoops] = await Promise.all(
    ['For loops', 'While loops'].map(async (name) => (await db.insertInto('concepts').values({ slug: `nm-${name.replace(' ', '-').toLowerCase()}-${tag}`, name, subject_id: null }).returning('id').executeTakeFirstOrThrow()).id),
  );
  const pathId = await asSystem(db, async (tx) => {
    await curriculum.insertPrerequisiteEdges(tx, [{ from: forLoops!, to: whileLoops! }]);
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
      subjectId: null,
      goalId: null,
      title: 'Python loops',
      description: null,
      levelFrom: 0,
      levelTo: 1,
      estimatedMinutes: 30,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        { title: 'Basics', summary: null, milestone: false, lessons: [{ title: 'Counting with for', kind: 'lesson', estMinutes: 15, objectives: [{ statement: 'Write a for loop', bloomLevel: 'apply', conceptIds: [forLoops!] }] }] },
        { title: 'More loops', summary: null, milestone: false, lessons: [{ title: 'Looping with while', kind: 'lesson', estMinutes: 15, objectives: [{ statement: 'Write a while loop', bloomLevel: 'apply', conceptIds: [whileLoops!] }] }] },
      ],
    });
    await curriculum.setPathStatus(tx, id, 'active', clock);
    await curriculum.enroll(tx, owner, id, null);
    return id;
  });
  const rows = await db.selectFrom('lessons').innerJoin('modules', 'modules.id', 'lessons.module_id').select(['lessons.id', 'modules.position']).where('lessons.path_id', '=', pathId).orderBy('modules.position').execute();
  return { pathId, forLoops: forLoops!, firstLesson: rows[0]!.id, secondLesson: rows[1]!.id };
}

async function answers(userId: string, conceptId: string, pathId: string, outcomes: number[]) {
  await asSystem(db, (tx) =>
    learner.insertEvidence(
      tx,
      outcomes.map((outcome, i) => ({
        userId,
        conceptId,
        type: 'assessment' as const,
        outcome,
        weight: 1,
        sourceType: 'response' as const,
        sourceId: randomUUID(),
        pathId,
        occurredAt: new Date(clock.getTime() - (outcomes.length - i) * 60_000),
      })),
    ),
  );
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('next moves', () => {
  it('starts with the first lesson', async () => {
    const me = await newUser();
    const { pathId, firstLesson } = await loopsPath(me);
    const view = await nextMovesService.getNextMoves(ctx(), me, pathId, { canGenerate: false });
    expect(view.actions).toHaveLength(1);
    expect(view.actions[0]).toMatchObject({ kind: 'continue_lesson', target: { lessonId: firstLesson }, title: 'Start “Counting with for”' });
    expect(view.complete).toBe(false);
  });

  it('sends the learner back to a weak prerequisite, offers the module test, and logs the ranking once', async () => {
    const me = await newUser();
    const { pathId, forLoops, firstLesson } = await loopsPath(me);
    await asSystem(db, (tx) => lessons.setCompleted(tx, { userId: me, lessonId: firstLesson, pathId, completed: true }));
    await answers(me, forLoops, pathId, [0, 0, 1, 0]);

    const view = await nextMovesService.getNextMoves(ctx(), me, pathId, { canGenerate: true });
    expect(view.actions.map((a) => a.kind)).toEqual(['revisit_prerequisite', 'take_module_test', 'continue_lesson']);
    expect(view.actions[0]).toMatchObject({ title: 'Revisit For loops', target: { conceptId: forLoops, lessonId: firstLesson } });
    expect(view.actions[0]!.reason).toBe('“Looping with while” builds on For loops, and you got 1 of your last 4 answers on it right.');
    expect(view.gaps).toEqual([expect.objectContaining({ kind: 'prerequisite', conceptId: forLoops, name: 'For loops' })]);

    // Without AI and without an existing test there is nothing to take.
    const offline = await nextMovesService.getNextMoves(ctx(), me, pathId, { canGenerate: false });
    expect(offline.actions.map((a) => a.kind)).toEqual(['revisit_prerequisite', 'continue_lesson']);

    await nextMovesService.getNextMoves(ctx(), me, pathId, { canGenerate: false });
    const logged = await asUser(db, me, (tx) => tx.selectFrom('recommendations').select(['batch_id', 'rank', 'action_kind', 'features', 'model_version']).where('path_id', '=', pathId).orderBy('created_at').orderBy('rank').execute());
    // Two different rankings were shown; the repeat of the second was not logged again.
    expect(new Set(logged.map((r) => r.batch_id)).size).toBe(2);
    expect(logged.map((r) => r.action_kind)).toEqual(['revisit_prerequisite', 'take_module_test', 'continue_lesson', 'revisit_prerequisite', 'continue_lesson']);
    expect(logged[0]).toMatchObject({ rank: 0, model_version: 'nba-v1', features: expect.objectContaining({ blocking_factor: 1 }) });
  });

  it('keeps the log server-written and private', async () => {
    const me = await newUser();
    const other = await newUser();
    const { pathId } = await loopsPath(me);
    await nextMovesService.getNextMoves(ctx(), me, pathId, { canGenerate: false });
    await expect(
      asUser(db, me, (tx) =>
        tx
          .insertInto('recommendations')
          .values({ user_id: me, path_id: pathId, batch_id: randomUUID(), rank: 0, action_kind: 'continue_lesson', target_id: pathId, score: 9, features: '{}', reason: 'Trust me', model_version: 'x' })
          .execute(),
      ),
    ).rejects.toThrow();
    expect(await asUser(db, other, (tx) => tx.selectFrom('recommendations').select('id').where('path_id', '=', pathId).execute())).toEqual([]);
    await expect(nextMovesService.getNextMoves(ctx(), other, pathId, { canGenerate: false })).rejects.toBeInstanceOf(ServiceError);
  });
});
