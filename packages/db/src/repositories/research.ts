import { sql } from 'kysely';
import type { Executor } from '../client';
import type { SourceKind, SourceStatus } from '../schema';

// Research Lab notebooks and sources (R1, D-034). Reads run as the learner (RLS); writes run as the
// system after the service has checked ownership and limits.

const NOTEBOOK_COLUMNS = ['notebooks.id', 'notebooks.title', 'notebooks.description', 'notebooks.created_at', 'notebooks.updated_at'] as const;
const SOURCE_COLUMNS = [
  'sources.id',
  'sources.notebook_id',
  'sources.kind',
  'sources.title',
  'sources.file_name',
  'sources.storage_path',
  'sources.bytes',
  'sources.sha256',
  'sources.status',
  'sources.error',
  'sources.meta',
  'sources.created_at',
  'sources.updated_at',
  'sources.ready_at',
] as const;

/** The learner's notebooks, most recently changed first, with their source counts and sizes. */
export async function listNotebooks(db: Executor, userId: string) {
  const rows = await db
    .selectFrom('notebooks')
    .leftJoin('sources', 'sources.notebook_id', 'notebooks.id')
    .select([
      ...NOTEBOOK_COLUMNS,
      (eb) => eb.fn.count<string>('sources.id').as('source_count'),
      (eb) => eb.fn.count<string>('sources.id').filterWhere('sources.status', '=', 'ready').as('ready_count'),
      (eb) => eb.fn.coalesce(eb.fn.sum<string>('sources.bytes'), sql<string>`0`).as('bytes'),
    ])
    .where('notebooks.user_id', '=', userId)
    .groupBy('notebooks.id')
    .orderBy('notebooks.updated_at', 'desc')
    .orderBy('notebooks.id')
    .execute();
  return rows.map((r) => ({ ...r, source_count: Number(r.source_count), ready_count: Number(r.ready_count), bytes: Number(r.bytes) }));
}

export async function getNotebook(db: Executor, userId: string, notebookId: string) {
  return db.selectFrom('notebooks').select(NOTEBOOK_COLUMNS).where('user_id', '=', userId).where('id', '=', notebookId).executeTakeFirst();
}

export async function countNotebooks(db: Executor, userId: string) {
  const row = await db.selectFrom('notebooks').select((eb) => eb.fn.countAll<string>().as('n')).where('user_id', '=', userId).executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function createNotebook(db: Executor, userId: string, input: { title: string; description: string | null }) {
  return db.insertInto('notebooks').values({ user_id: userId, title: input.title, description: input.description }).returning(NOTEBOOK_COLUMNS.map((c) => c.replace('notebooks.', '')) as ['id', 'title', 'description', 'created_at', 'updated_at']).executeTakeFirstOrThrow();
}

export async function updateNotebook(db: Executor, userId: string, notebookId: string, input: { title: string; description: string | null }) {
  const row = await db
    .updateTable('notebooks')
    .set({ title: input.title, description: input.description })
    .where('user_id', '=', userId)
    .where('id', '=', notebookId)
    .returning('id')
    .executeTakeFirst();
  return Boolean(row);
}

/** Marks the notebook as changed, so lists show it first. */
export async function touchNotebook(db: Executor, notebookId: string) {
  await db.updateTable('notebooks').set({ updated_at: sql`now()` }).where('id', '=', notebookId).execute();
}

/** Deletes the notebook (its sources, texts and chunks cascade) and returns the stored file paths. */
export async function deleteNotebook(db: Executor, userId: string, notebookId: string) {
  const paths = await db.selectFrom('sources').select('storage_path').where('user_id', '=', userId).where('notebook_id', '=', notebookId).execute();
  const deleted = await db.deleteFrom('notebooks').where('user_id', '=', userId).where('id', '=', notebookId).returning('id').executeTakeFirst();
  return deleted ? paths.map((p) => p.storage_path) : null;
}

export async function listSources(db: Executor, userId: string, notebookId: string) {
  return db.selectFrom('sources').select(SOURCE_COLUMNS).where('user_id', '=', userId).where('notebook_id', '=', notebookId).orderBy('created_at').orderBy('id').execute();
}

export async function getSource(db: Executor, userId: string, sourceId: string) {
  return db.selectFrom('sources').select([...SOURCE_COLUMNS, 'sources.user_id']).where('user_id', '=', userId).where('id', '=', sourceId).executeTakeFirst();
}

/** For the worker, which knows the source but not (yet) trusts the payload's user. */
export async function getSourceById(db: Executor, sourceId: string) {
  return db.selectFrom('sources').select([...SOURCE_COLUMNS, 'sources.user_id']).where('id', '=', sourceId).executeTakeFirst();
}

export async function countSources(db: Executor, notebookId: string) {
  const row = await db.selectFrom('sources').select((eb) => eb.fn.countAll<string>().as('n')).where('notebook_id', '=', notebookId).executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Bytes of every source the learner has, including ones still uploading. */
export async function userBytes(db: Executor, userId: string) {
  const row = await db
    .selectFrom('sources')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<string>('bytes'), sql<string>`0`).as('n'))
    .where('user_id', '=', userId)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export interface NewSource {
  id: string;
  notebookId: string;
  userId: string;
  kind: SourceKind;
  title: string;
  fileName: string | null;
  storagePath: string;
  bytes: number;
  status: SourceStatus;
}

export async function insertSource(db: Executor, s: NewSource) {
  return db
    .insertInto('sources')
    .values({
      id: s.id,
      notebook_id: s.notebookId,
      user_id: s.userId,
      kind: s.kind,
      title: s.title,
      file_name: s.fileName,
      storage_path: s.storagePath,
      bytes: s.bytes,
      status: s.status,
    })
    .returning(['id', 'status'])
    .executeTakeFirstOrThrow();
}

/** Moves a source between states; `from` guards against racing updates. Returns false if it didn't apply. */
export async function setSourceStatus(
  db: Executor,
  sourceId: string,
  update: { status: SourceStatus; error?: string | null; bytes?: number; from?: SourceStatus[] },
) {
  let q = db
    .updateTable('sources')
    .set({
      status: update.status,
      error: update.error ?? null,
      ...(update.bytes !== undefined ? { bytes: update.bytes } : {}),
    })
    .where('id', '=', sourceId);
  if (update.from) q = q.where('status', 'in', update.from);
  const row = await q.returning('id').executeTakeFirst();
  return Boolean(row);
}

export async function renameSource(db: Executor, userId: string, sourceId: string, title: string) {
  const row = await db.updateTable('sources').set({ title }).where('user_id', '=', userId).where('id', '=', sourceId).returning('id').executeTakeFirst();
  return Boolean(row);
}

/** Another source in the notebook with the same content, if any. */
export async function findDuplicate(db: Executor, notebookId: string, sha256: string, exceptId: string) {
  return db.selectFrom('sources').select(['id', 'title']).where('notebook_id', '=', notebookId).where('sha256', '=', sha256).where('id', '!=', exceptId).executeTakeFirst();
}

export async function deleteSource(db: Executor, userId: string, sourceId: string) {
  const row = await db.deleteFrom('sources').where('user_id', '=', userId).where('id', '=', sourceId).returning(['storage_path', 'notebook_id']).executeTakeFirst();
  return row ?? null;
}

export interface ChunkInput {
  ordinal: number;
  text: string;
  tokenCount: number;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string[];
  charStart: number;
  charEnd: number;
}

/** Stores the result of ingesting a source, replacing any earlier result, and marks it ready. */
export async function saveIngest(
  db: Executor,
  input: { sourceId: string; userId: string; sha256: string; text: string; parts: unknown; outline: unknown; meta: Record<string, unknown>; chunks: ChunkInput[] },
) {
  await db.deleteFrom('document_chunks').where('source_id', '=', input.sourceId).execute();
  await db.deleteFrom('source_texts').where('source_id', '=', input.sourceId).execute();
  await db
    .insertInto('source_texts')
    .values({ source_id: input.sourceId, user_id: input.userId, text: input.text, parts: JSON.stringify(input.parts), outline: JSON.stringify(input.outline) })
    .execute();
  for (let i = 0; i < input.chunks.length; i += 200) {
    await db
      .insertInto('document_chunks')
      .values(
        input.chunks.slice(i, i + 200).map((c) => ({
          source_id: input.sourceId,
          user_id: input.userId,
          ordinal: c.ordinal,
          text: c.text,
          token_count: c.tokenCount,
          page_start: c.pageStart,
          page_end: c.pageEnd,
          heading_path: c.headingPath,
          char_start: c.charStart,
          char_end: c.charEnd,
        })),
      )
      .execute();
  }
  const row = await db
    .updateTable('sources')
    .set({ status: 'ready', error: null, sha256: input.sha256, meta: JSON.stringify(input.meta), ready_at: sql`now()` })
    .where('id', '=', input.sourceId)
    .where('status', '=', 'processing')
    .returning('id')
    .executeTakeFirst();
  return Boolean(row);
}

/** The reader's parts and outline, without the text. */
export async function getTextLayout(db: Executor, sourceId: string) {
  return db
    .selectFrom('source_texts')
    .select(['parts', 'outline', sql<number>`char_length(text)`.as('length')])
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
}

/** A slice of the source text; `start` and `end` are 0-based character offsets. */
export async function getTextSlice(db: Executor, sourceId: string, start: number, end: number) {
  const row = await db
    .selectFrom('source_texts')
    .select(sql<string>`substr(text, ${start + 1}, ${Math.max(0, end - start)})`.as('slice'))
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
  return row?.slice ?? null;
}

export async function getChunk(db: Executor, userId: string, chunkId: string) {
  return db
    .selectFrom('document_chunks')
    .select(['id', 'source_id', 'ordinal', 'text', 'page_start', 'page_end', 'heading_path', 'char_start', 'char_end'])
    .where('user_id', '=', userId)
    .where('id', '=', chunkId)
    .executeTakeFirst();
}

export async function countChunks(db: Executor, sourceId: string) {
  const row = await db.selectFrom('document_chunks').select((eb) => eb.fn.countAll<string>().as('n')).where('source_id', '=', sourceId).executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Paths of every file the learner has stored (for account deletion). */
export async function userStoragePaths(db: Executor, userId: string) {
  const rows = await db.selectFrom('sources').select('storage_path').where('user_id', '=', userId).execute();
  return rows.map((r) => r.storage_path);
}

/** Serialises a learner's source changes within a transaction, so limits hold under concurrency. */
export async function lockLearner(db: Executor, userId: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`research:${userId}`}, 0))`.execute(db);
}
