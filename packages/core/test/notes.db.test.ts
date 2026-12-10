import { randomUUID } from 'node:crypto';
import { asSystem, createDb, curriculum, jobs, lessons, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { notesService, ServiceError, type ServiceContext } from '../src';

let db: Db;
const now = new Date('2026-12-13T12:00:00Z');

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

const ctx = (): ServiceContext => ({ db, createTextModel: null, now: () => now });

/** A started path whose first lesson has a ready version. */
async function readyLesson(owner: string, withContent = true, draft = false) {
  const pathId = await asSystem(db, async (tx) => {
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
      subjectId: null,
      goalId: null,
      title: 'Statistics basics',
      description: null,
      levelFrom: 0,
      levelTo: 2,
      estimatedMinutes: 20,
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
          lessons: [{ title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [] }] }],
        },
      ],
    });
    if (draft) return id;
    await curriculum.setPathStatus(tx, id, 'active', now);
    await curriculum.enroll(tx, owner, id, null);
    return id;
  });
  const lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
  if (withContent) {
    await asSystem(db, async (tx) => {
      const job = await jobs.enqueueJob(tx, { userId: owner, kind: 'lesson.generate', payload: {}, idempotencyKey: `k:${lessonId}`, targetId: lessonId });
      const v = await lessons.startVersion(tx, { lessonId, pathId, jobId: job.id, adjustment: null, promptId: 'lesson', promptVersion: 1 });
      await lessons.finishVersion(tx, v, '## The mean\n\nAdd the values and divide by how many there are.', 'm');
      // Leave no queued job behind for other suites' job runners to claim.
      await tx.updateTable('generation_jobs').set({ status: 'succeeded', finished_at: new Date() }).where('id', '=', job.id).execute();
    });
  }
  return { pathId, lessonId };
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('notes service', () => {
  it('writes, lists, edits and deletes notes on a lesson', async () => {
    const me = await newUser();
    const { lessonId, pathId } = await readyLesson(me);
    const note = await notesService.createNote(ctx(), me, lessonId, { body: 'Median: the middle', quote: 'middle value', sectionId: 's-the-median', sectionTitle: 'The median' });
    await notesService.createNote(ctx(), me, lessonId, { body: 'Second' });
    expect((await notesService.getLessonNotes(ctx(), me, lessonId)).notes.map((n) => n.body)).toEqual(['Median: the middle', 'Second']);

    await notesService.updateNote(ctx(), me, note.id, { body: 'Median: the middle value' });
    const list = await notesService.listNotes(ctx(), me, { query: 'middle' });
    expect(list.notes).toHaveLength(1);
    expect(list.notes[0]).toMatchObject({ body: 'Median: the middle value', lesson_title: 'Mean and median' });
    expect(list.bookmarks).toBeNull(); // only on the unfiltered first page
    expect(list.paths).toEqual([{ id: pathId, title: 'Statistics basics' }]);

    await notesService.deleteNote(ctx(), me, note.id);
    await expect(notesService.deleteNote(ctx(), me, note.id)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('pages the notes list', async () => {
    const me = await newUser();
    const { lessonId } = await readyLesson(me);
    for (let i = 0; i < 52; i++) await notesService.createNote(ctx(), me, lessonId, { body: `Note ${i}` });
    const first = await notesService.listNotes(ctx(), me, {});
    expect(first.notes).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await notesService.listNotes(ctx(), me, { cursor: first.nextCursor! });
    expect(second.notes).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.notes, ...second.notes].map((n) => n.id)).size).toBe(52);
  });

  it('validates input and refuses other learners and draft paths', async () => {
    const me = await newUser();
    const other = await newUser();
    const { lessonId } = await readyLesson(me);
    await expect(notesService.createNote(ctx(), me, lessonId, { body: '  ' })).rejects.toMatchObject({ code: 'validation' });
    await expect(notesService.createNote(ctx(), other, lessonId, { body: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(notesService.getLessonNotes(ctx(), other, lessonId)).rejects.toBeInstanceOf(ServiceError);
    await expect(notesService.setBookmark(ctx(), other, lessonId, {})).rejects.toMatchObject({ code: 'not_found' });
    const n = await notesService.createNote(ctx(), me, lessonId, { body: 'mine' });
    await expect(notesService.updateNote(ctx(), other, n.id, { body: 'theirs' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(notesService.createNote(ctx(), me, 'not-a-uuid', { body: 'x' })).rejects.toMatchObject({ code: 'not_found' });

    const draft = await readyLesson(me, false, true);
    await expect(notesService.createNote(ctx(), me, draft.lessonId, { body: 'x' })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps one bookmark per lesson and lists it', async () => {
    const me = await newUser();
    const { lessonId } = await readyLesson(me);
    await notesService.setBookmark(ctx(), me, lessonId, { sectionId: 's-the-mean', sectionTitle: 'The mean' });
    await notesService.setBookmark(ctx(), me, lessonId, { sectionId: 's-the-median', sectionTitle: 'The median' });
    expect((await notesService.getLessonNotes(ctx(), me, lessonId)).bookmark).toMatchObject({ section_id: 's-the-median' });
    expect((await notesService.listNotes(ctx(), me, {})).bookmarks).toHaveLength(1);
    await notesService.removeBookmark(ctx(), me, lessonId);
    expect((await notesService.getLessonNotes(ctx(), me, lessonId)).bookmark).toBeNull();
  });
});
