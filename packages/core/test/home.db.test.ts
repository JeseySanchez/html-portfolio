import { randomUUID } from 'node:crypto';
import { asSystem, asUser, createDb, curriculum, study, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { homeService, lessonsService, type ServiceContext } from '../src';
import { addDays, localDay } from '../src/domain';

let db: Db;
const clock = new Date('2026-12-19T02:30:00Z');
const ctx = (): ServiceContext => ({ db, createTextModel: null, now: () => clock });

async function newUser(timezone = 'UTC') {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  await db.updateTable('profiles').set({ timezone }).where('user_id', '=', id).execute();
  return id;
}

async function startedPath(owner: string) {
  const pathId = await asSystem(db, async (tx) => {
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
      subjectId: null,
      goalId: null,
      title: 'Watercolour basics',
      description: null,
      levelFrom: 0,
      levelTo: 1,
      estimatedMinutes: 40,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        {
          title: 'Washes',
          summary: null,
          milestone: false,
          lessons: [
            { title: 'Flat washes', kind: 'lesson', estMinutes: 20, objectives: [] },
            { title: 'Graded washes', kind: 'lesson', estMinutes: 20, objectives: [] },
          ],
        },
      ],
    });
    await curriculum.setPathStatus(tx, id, 'active', clock);
    await curriculum.enroll(tx, owner, id, null);
    return id;
  });
  const lessons = await db.selectFrom('lessons').select(['id', 'position']).where('path_id', '=', pathId).orderBy('position').execute();
  return { pathId, first: lessons[0]!.id, second: lessons[1]!.id };
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('learning home', () => {
  it('starts empty: no resume, nothing due, a quiet week, no streak yet', async () => {
    const me = await newUser();
    const home = await homeService.getHome(ctx(), me);
    expect(home).toMatchObject({ resume: null, reviews: { due: 0, total: 0, nextDue: null }, paths: [], streak: { days: 0, includesToday: false } });
    expect(home.week).toMatchObject({ minutes: 0, activeDays: 0, targetMinutes: 180 });
    expect(home.week.days).toHaveLength(7);
  });

  it('counts reading and finished lessons on the learner’s own day, once per lesson', async () => {
    const me = await newUser('America/Los_Angeles');
    const { pathId, first } = await startedPath(me);
    await lessonsService.recordActivity(ctx(), me, first, { seconds: 90, position: 0.5 });
    await lessonsService.recordActivity(ctx(), me, first, { seconds: 120, position: 0.6 });

    let home = await homeService.getHome(ctx(), me);
    expect(home.resume).toMatchObject({ lessonId: first, lessonTitle: 'Flat washes', pathTitle: 'Watercolour basics', percent: 60, minutesLeft: 8 });
    expect(home.paths).toEqual([expect.objectContaining({ id: pathId, completed: 0, total: 2, nextLesson: { id: first, title: 'Flat washes' } })]);
    expect(home.week.minutes).toBe(4); // 210 seconds
    // 02:30 UTC on the 19th is still the 18th in Los Angeles.
    expect(home.week.days.at(-1)).toEqual({ day: '2026-12-18', minutes: 4, active: true });

    await lessonsService.setLessonCompleted(ctx(), me, first, true);
    await lessonsService.setLessonCompleted(ctx(), me, first, true);
    await lessonsService.setLessonCompleted(ctx(), me, first, false);
    await lessonsService.setLessonCompleted(ctx(), me, first, true);
    home = await homeService.getHome(ctx(), me);
    // Marking it read twice counts once; unmarking and marking it again counts again (no history is kept).
    expect(home.week.lessonsCompleted).toBe(2);
    expect(home.resume).toBeNull();
    expect(home.paths[0]).toMatchObject({ completed: 1, nextLesson: { title: 'Graded washes' } });
  });

  it('shows a streak only to learners with gamification on', async () => {
    const me = await newUser();
    const today = localDay(clock, 'UTC');
    await asSystem(db, async (tx) => {
      await study.addStudy(tx, me, addDays(today, -2), { reviews: 3 });
      await study.addStudy(tx, me, addDays(today, -1), { readingSeconds: 600 });
    });
    // On by default (onboarding asks).
    expect((await homeService.getHome(ctx(), me)).streak).toEqual({ days: 2, includesToday: false });
    await db.updateTable('learning_preferences').set({ gamification_enabled: false }).where('user_id', '=', me).execute();
    expect((await homeService.getHome(ctx(), me)).streak).toBeNull();
  });

  it('keeps study days server-written and private', async () => {
    const me = await newUser();
    const other = await newUser();
    await asSystem(db, (tx) => study.addStudy(tx, me, '2026-12-18', { readingSeconds: 60 }));
    await expect(asUser(db, me, (tx) => tx.insertInto('study_days').values({ user_id: me, day: '2026-12-17', reading_seconds: 9999 }).execute())).rejects.toThrow();
    await expect(asUser(db, me, (tx) => tx.updateTable('study_days').set({ reading_seconds: 9999 }).where('user_id', '=', me).execute())).rejects.toThrow();
    expect(await asUser(db, other, (tx) => tx.selectFrom('study_days').select('day').where('user_id', '=', me).execute())).toEqual([]);
    expect(await asUser(db, me, (tx) => tx.selectFrom('study_days').select(['day', 'reading_seconds']).execute())).toEqual([{ day: '2026-12-18', reading_seconds: 60 }]);
  });
});
