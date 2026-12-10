import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, curriculum, notes, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let pathId: string;
let lessonId: string;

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
    }),
  );
  lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
});
afterAll(() => db.destroy());

describe('notes', () => {
  it('lets a learner write, search, edit and delete their own notes', async () => {
    const a = await asUser(db, alice, (tx) =>
      notes.createNote(tx, { userId: alice, lessonId, pathId, body: 'The median ignores outliers', quote: 'middle value', sectionId: 'the-median', sectionTitle: 'The median' }),
    );
    await asUser(db, alice, (tx) => notes.createNote(tx, { userId: alice, lessonId, pathId, body: '50% of values lie below it', quote: null, sectionId: null, sectionTitle: null }));
    expect(await asUser(db, alice, (tx) => notes.listForLesson(tx, alice, lessonId))).toHaveLength(2);

    const found = await asUser(db, alice, (tx) => notes.listNotes(tx, alice, { query: 'OUTLIER', limit: 10 }));
    expect(found.map((n) => n.id)).toEqual([a.id]);
    expect(found[0]).toMatchObject({ lesson_title: 'Mean and median', path_title: 'Statistics basics' });
    // LIKE wildcards in the search are matched literally.
    expect(await asUser(db, alice, (tx) => notes.listNotes(tx, alice, { query: '50%', limit: 10 }))).toHaveLength(1);
    expect(await asUser(db, alice, (tx) => notes.listNotes(tx, alice, { query: '_', limit: 10 }))).toHaveLength(0);

    // Paging by (updated_at, id).
    const first = await asUser(db, alice, (tx) => notes.listNotes(tx, alice, { limit: 1 }));
    const rest = await asUser(db, alice, (tx) => notes.listNotes(tx, alice, { limit: 10, before: { updatedAt: first[0]!.updated_at, id: first[0]!.id } }));
    expect(rest).toHaveLength(1);
    expect(rest[0]!.id).not.toBe(first[0]!.id);

    expect(await asUser(db, alice, (tx) => notes.updateNote(tx, alice, a.id, 'Edited'))).toBeDefined();
    expect((await asUser(db, alice, (tx) => notes.getNote(tx, alice, a.id)))?.body).toBe('Edited');
    expect(await asUser(db, alice, (tx) => notes.deleteNote(tx, alice, a.id))).not.toBeNull();
    expect(await asUser(db, alice, (tx) => notes.listForLesson(tx, alice, lessonId))).toHaveLength(1);
  });

  it('keeps notes private and only on lessons the learner can read', async () => {
    const n = await asUser(db, alice, (tx) => notes.createNote(tx, { userId: alice, lessonId, pathId, body: 'Private', quote: null, sectionId: null, sectionTitle: null }));
    expect(await asUser(db, bob, (tx) => notes.getNote(tx, alice, n.id))).toBeUndefined();
    expect(await asUser(db, bob, (tx) => notes.updateNote(tx, alice, n.id, 'Hacked'))).toBeUndefined();
    expect(await asUser(db, bob, (tx) => notes.deleteNote(tx, alice, n.id))).toBeNull();
    // Bob can't annotate Alice's lesson, nor write a note in Alice's name.
    await expect(asUser(db, bob, (tx) => notes.createNote(tx, { userId: bob, lessonId, pathId, body: 'x', quote: null, sectionId: null, sectionTitle: null }))).rejects.toThrow(/row-level security/);
    await expect(asUser(db, bob, (tx) => notes.createNote(tx, { userId: alice, lessonId, pathId, body: 'x', quote: null, sectionId: null, sectionTitle: null }))).rejects.toThrow(/row-level security/);
    // Only the body can change after writing.
    await expect(asUser(db, alice, (tx) => tx.updateTable('notes').set({ quote: 'changed' }).where('id', '=', n.id).execute())).rejects.toThrow(/permission denied/);
    // Bad input is refused by the database too.
    await expect(asUser(db, alice, (tx) => notes.createNote(tx, { userId: alice, lessonId, pathId, body: '   ', quote: null, sectionId: null, sectionTitle: null }))).rejects.toThrow(/check constraint/);
    await expect(asUser(db, alice, (tx) => notes.createNote(tx, { userId: alice, lessonId, pathId, body: 'x', quote: null, sectionId: 'Bad Id!', sectionTitle: null }))).rejects.toThrow(/check constraint/);
  });
});

describe('bookmarks', () => {
  it('keeps one bookmark per lesson that moves to the latest section', async () => {
    await asUser(db, alice, (tx) => notes.setBookmark(tx, { userId: alice, lessonId, pathId, sectionId: 'the-mean', sectionTitle: 'The mean' }));
    await asUser(db, alice, (tx) => notes.setBookmark(tx, { userId: alice, lessonId, pathId, sectionId: 'the-median', sectionTitle: 'The median' }));
    const list = await asUser(db, alice, (tx) => notes.listBookmarks(tx, alice));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ section_id: 'the-median', lesson_title: 'Mean and median' });
    expect(await asUser(db, bob, (tx) => notes.listBookmarks(tx, alice))).toEqual([]);
    await expect(asUser(db, bob, (tx) => notes.setBookmark(tx, { userId: bob, lessonId, pathId, sectionId: null, sectionTitle: null }))).rejects.toThrow(/row-level security/);
    expect(await asUser(db, alice, (tx) => notes.deleteBookmark(tx, alice, lessonId))).toBe(true);
    expect(await asUser(db, alice, (tx) => notes.getBookmark(tx, alice, lessonId))).toBeUndefined();
  });

  it('removes notes and bookmarks with the path', async () => {
    await asUser(db, alice, (tx) => notes.setBookmark(tx, { userId: alice, lessonId, pathId, sectionId: null, sectionTitle: null }));
    await asSystem(db, (tx) => tx.deleteFrom('learning_paths').where('id', '=', pathId).execute());
    expect(await asSystem(db, (tx) => tx.selectFrom('notes').select('id').where('path_id', '=', pathId).execute())).toEqual([]);
    expect(await asSystem(db, (tx) => tx.selectFrom('bookmarks').select('id').where('path_id', '=', pathId).execute())).toEqual([]);
  });
});
