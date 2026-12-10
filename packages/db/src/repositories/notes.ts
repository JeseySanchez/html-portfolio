import type { Executor } from '../client';

// Notes and bookmarks are the learner's own words: services write them as the learner (asUser), and
// RLS limits every statement to their own rows on lessons they can read.

const NOTE_COLUMNS = ['notes.id', 'notes.lesson_id', 'notes.path_id', 'notes.body', 'notes.quote', 'notes.section_id', 'notes.section_title', 'notes.created_at', 'notes.updated_at'] as const;

export async function listForLesson(db: Executor, userId: string, lessonId: string) {
  return db.selectFrom('notes').select(NOTE_COLUMNS).where('user_id', '=', userId).where('lesson_id', '=', lessonId).orderBy('created_at').orderBy('id').execute();
}

export async function countForLesson(db: Executor, userId: string, lessonId: string) {
  const row = await db.selectFrom('notes').select((eb) => eb.fn.countAll<string>().as('n')).where('user_id', '=', userId).where('lesson_id', '=', lessonId).executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Escapes LIKE wildcards so the learner's text is matched literally. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * The learner's notes, newest first, with the lesson and path they belong to. `before` is the
 * (updated_at, id) of the last note on the previous page.
 */
export async function listNotes(db: Executor, userId: string, opts: { query?: string; pathId?: string; before?: { updatedAt: Date; id: string }; limit: number }) {
  let q = db
    .selectFrom('notes')
    .innerJoin('lessons', 'lessons.id', 'notes.lesson_id')
    .innerJoin('learning_paths', 'learning_paths.id', 'notes.path_id')
    .select([...NOTE_COLUMNS, 'lessons.title as lesson_title', 'learning_paths.title as path_title'])
    .where('notes.user_id', '=', userId);
  if (opts.query) {
    const pattern = likePattern(opts.query);
    q = q.where((eb) => eb.or([eb('notes.body', 'ilike', pattern), eb('notes.quote', 'ilike', pattern), eb('lessons.title', 'ilike', pattern)]));
  }
  if (opts.pathId) q = q.where('notes.path_id', '=', opts.pathId);
  if (opts.before) {
    const { updatedAt, id } = opts.before;
    q = q.where((eb) => eb.or([eb('notes.updated_at', '<', updatedAt), eb.and([eb('notes.updated_at', '=', updatedAt), eb('notes.id', '<', id)])]));
  }
  return q.orderBy('notes.updated_at', 'desc').orderBy('notes.id', 'desc').limit(opts.limit).execute();
}

export async function getNote(db: Executor, userId: string, noteId: string) {
  return db.selectFrom('notes').select(NOTE_COLUMNS).where('user_id', '=', userId).where('id', '=', noteId).executeTakeFirst();
}

export async function createNote(
  db: Executor,
  input: { userId: string; lessonId: string; pathId: string; body: string; quote: string | null; sectionId: string | null; sectionTitle: string | null },
) {
  return db
    .insertInto('notes')
    .values({
      user_id: input.userId,
      lesson_id: input.lessonId,
      path_id: input.pathId,
      body: input.body,
      quote: input.quote,
      section_id: input.sectionId,
      section_title: input.sectionTitle,
    })
    .returning(['id', 'lesson_id', 'path_id', 'body', 'quote', 'section_id', 'section_title', 'created_at', 'updated_at'])
    .executeTakeFirstOrThrow();
}

export async function updateNote(db: Executor, userId: string, noteId: string, body: string) {
  return db.updateTable('notes').set({ body }).where('user_id', '=', userId).where('id', '=', noteId).returning(['id', 'lesson_id', 'updated_at']).executeTakeFirst();
}

export async function deleteNote(db: Executor, userId: string, noteId: string) {
  const row = await db.deleteFrom('notes').where('user_id', '=', userId).where('id', '=', noteId).returning(['id', 'lesson_id']).executeTakeFirst();
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Bookmarks: one per lesson, remembering a section
// ---------------------------------------------------------------------------

export async function getBookmark(db: Executor, userId: string, lessonId: string) {
  return db.selectFrom('bookmarks').select(['id', 'lesson_id', 'section_id', 'section_title', 'updated_at']).where('user_id', '=', userId).where('lesson_id', '=', lessonId).executeTakeFirst();
}

export async function setBookmark(db: Executor, input: { userId: string; lessonId: string; pathId: string; sectionId: string | null; sectionTitle: string | null }) {
  return db
    .insertInto('bookmarks')
    .values({ user_id: input.userId, lesson_id: input.lessonId, path_id: input.pathId, section_id: input.sectionId, section_title: input.sectionTitle })
    .onConflict((oc) => oc.columns(['user_id', 'lesson_id']).doUpdateSet({ section_id: input.sectionId, section_title: input.sectionTitle }))
    .returning(['id', 'lesson_id', 'section_id', 'section_title', 'updated_at'])
    .executeTakeFirstOrThrow();
}

export async function deleteBookmark(db: Executor, userId: string, lessonId: string) {
  const row = await db.deleteFrom('bookmarks').where('user_id', '=', userId).where('lesson_id', '=', lessonId).returning('id').executeTakeFirst();
  return Boolean(row);
}

/** The learner's bookmarks, newest first, with lesson and path titles. */
export async function listBookmarks(db: Executor, userId: string, limit = 200) {
  return db
    .selectFrom('bookmarks')
    .innerJoin('lessons', 'lessons.id', 'bookmarks.lesson_id')
    .innerJoin('learning_paths', 'learning_paths.id', 'bookmarks.path_id')
    .select(['bookmarks.id', 'bookmarks.lesson_id', 'bookmarks.path_id', 'bookmarks.section_id', 'bookmarks.section_title', 'bookmarks.updated_at', 'lessons.title as lesson_title', 'learning_paths.title as path_title'])
    .where('bookmarks.user_id', '=', userId)
    .orderBy('bookmarks.updated_at', 'desc')
    .limit(limit)
    .execute();
}

/** Paths the learner has notes in, for the filter on the notes page. */
export async function pathsWithNotes(db: Executor, userId: string) {
  return db
    .selectFrom('notes')
    .innerJoin('learning_paths', 'learning_paths.id', 'notes.path_id')
    .select(['learning_paths.id', 'learning_paths.title'])
    .where('notes.user_id', '=', userId)
    .groupBy(['learning_paths.id', 'learning_paths.title'])
    .orderBy('learning_paths.title')
    .execute();
}
