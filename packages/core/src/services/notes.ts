import { asUser, notes } from '@lumen/db';
import { z } from 'zod';
import { bookmarkInputSchema, noteInputSchema, NOTES_PAGE_SIZE, NOTES_PER_LESSON, noteUpdateSchema } from '../domain';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid, loadOwnedLesson } from './lessons';

const NOTE_NOT_FOUND = 'This note no longer exists.';

/** The database caps notes and bookmarks per learner (trigger); say so plainly. */
function mapCap(error: unknown): never {
  if (error instanceof Error && /limit reached/.test(error.message)) {
    throw new ServiceError('conflict', 'You’ve reached the limit for notes. Delete some old ones to add more.');
  }
  throw error;
}

/** A lesson's notes and bookmark, for the lesson page. */
export async function getLessonNotes(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  return asUser(ctx.db, userId, async (tx) => {
    await loadOwnedLesson(tx, userId, lessonId);
    const [list, bookmark] = await Promise.all([notes.listForLesson(tx, userId, lessonId), notes.getBookmark(tx, userId, lessonId)]);
    return { notes: list, bookmark: bookmark ?? null };
  });
}
export type LessonNotesView = Awaited<ReturnType<typeof getLessonNotes>>;

export async function createNote(ctx: ServiceContext, userId: string, lessonId: string, raw: unknown) {
  assertUuid(lessonId);
  const parsed = noteInputSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;
  return asUser(ctx.db, userId, async (tx) => {
    const { tree } = await loadOwnedLesson(tx, userId, lessonId);
    if ((await notes.countForLesson(tx, userId, lessonId)) >= NOTES_PER_LESSON) {
      throw new ServiceError('conflict', `A lesson can have up to ${NOTES_PER_LESSON} notes. Delete or combine some first.`);
    }
    return notes.createNote(tx, { userId, lessonId, pathId: tree.id, ...input }).catch(mapCap);
  });
}

export async function updateNote(ctx: ServiceContext, userId: string, noteId: string, raw: unknown) {
  assertUuid(noteId);
  const parsed = noteUpdateSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const row = await asUser(ctx.db, userId, (tx) => notes.updateNote(tx, userId, noteId, parsed.data.body));
  if (!row) throw new ServiceError('not_found', NOTE_NOT_FOUND);
  return row;
}

export async function deleteNote(ctx: ServiceContext, userId: string, noteId: string) {
  assertUuid(noteId);
  const row = await asUser(ctx.db, userId, (tx) => notes.deleteNote(tx, userId, noteId));
  if (!row) throw new ServiceError('not_found', NOTE_NOT_FOUND);
  return row;
}

/** Bookmarks the lesson at a section (or moves the bookmark there). */
export async function setBookmark(ctx: ServiceContext, userId: string, lessonId: string, raw: unknown) {
  assertUuid(lessonId);
  const parsed = bookmarkInputSchema.safeParse(raw ?? {});
  if (!parsed.success) throw validationError(parsed.error.issues);
  return asUser(ctx.db, userId, async (tx) => {
    const { tree } = await loadOwnedLesson(tx, userId, lessonId);
    return notes.setBookmark(tx, { userId, lessonId, pathId: tree.id, ...parsed.data }).catch(mapCap);
  });
}

export async function removeBookmark(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  await asUser(ctx.db, userId, (tx) => notes.deleteBookmark(tx, userId, lessonId));
}

// ---------------------------------------------------------------------------
// The notes page
// ---------------------------------------------------------------------------

/** Opaque "show more" cursor: the last note's (updated_at, id). */
export function encodeCursor(updatedAt: Date, id: string) {
  return Buffer.from(`${updatedAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): { updatedAt: Date; id: string } | undefined {
  if (!cursor || cursor.length > 200) return undefined;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const updatedAt = new Date(iso ?? '');
  if (Number.isNaN(updatedAt.getTime()) || !id || !z.uuid().safeParse(id).success) return undefined;
  return { updatedAt, id };
}

const listSchema = z.object({
  query: z
    .string()
    .optional()
    .transform((v) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) || undefined),
  pathId: z
    .string()
    .optional()
    .transform((v) => (v && z.uuid().safeParse(v).success ? v : undefined)),
  cursor: z.string().optional(),
});

/** All of the learner's notes (newest first, searchable, by path) and their bookmarks. */
export async function listNotes(ctx: ServiceContext, userId: string, raw: { query?: string; pathId?: string; cursor?: string }) {
  const { query, pathId, cursor } = listSchema.parse(raw);
  const before = decodeCursor(cursor);
  return asUser(ctx.db, userId, async (tx) => {
    const [rows, bookmarks, paths] = await Promise.all([
      notes.listNotes(tx, userId, { query, pathId, before, limit: NOTES_PAGE_SIZE + 1 }),
      before || query || pathId ? Promise.resolve(null) : notes.listBookmarks(tx, userId),
      notes.pathsWithNotes(tx, userId),
    ]);
    const page = rows.slice(0, NOTES_PAGE_SIZE);
    const last = page.at(-1);
    return {
      notes: page,
      nextCursor: rows.length > NOTES_PAGE_SIZE && last ? encodeCursor(last.updated_at, last.id) : null,
      bookmarks,
      paths,
      filter: { query: query ?? '', pathId: pathId ?? null, paged: Boolean(before) },
    };
  });
}
export type NotesListView = Awaited<ReturnType<typeof listNotes>>;
