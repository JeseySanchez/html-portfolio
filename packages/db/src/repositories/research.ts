import { sql } from 'kysely';
import type { Executor } from '../client';
import type { ResearchModeValue, SourceKind, SourceStatus } from '../schema';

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
  input: { sourceId: string; userId: string; notebookId: string; sha256: string; text: string; parts: unknown; outline: unknown; meta: Record<string, unknown>; chunks: ChunkInput[] },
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
          notebook_id: input.notebookId,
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

// ---------------------------------------------------------------------------------------------
// Search (R2, D-035)

/** Chunks of a source still without an embedding from `model`, in order. */
export async function chunksToEmbed(db: Executor, sourceId: string, model: string, limit: number) {
  return db
    .selectFrom('document_chunks')
    .select(['id', 'text', 'heading_path'])
    .where('source_id', '=', sourceId)
    .where((eb) => eb.or([eb('embedding', 'is', null), eb('embedding_model', '!=', model)]))
    .orderBy('ordinal')
    .limit(limit)
    .execute();
}

export async function saveEmbeddings(db: Executor, model: string, rows: { id: string; vector: number[] }[]) {
  for (const row of rows) {
    await db
      .updateTable('document_chunks')
      .set({ embedding: `[${row.vector.join(',')}]`, embedding_model: model })
      .where('id', '=', row.id)
      .execute();
  }
}

/** Ready sources with chunks that lack an embedding from `model` (for the worker's backfill). */
export async function sourcesNeedingEmbeddings(db: Executor, model: string, limit: number) {
  return db
    .selectFrom('sources')
    .select(['sources.id', 'sources.user_id'])
    .where('sources.status', '=', 'ready')
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('document_chunks')
          .select('document_chunks.id')
          .whereRef('document_chunks.source_id', '=', 'sources.id')
          .where((e) => e.or([e('document_chunks.embedding', 'is', null), e('document_chunks.embedding_model', '!=', model)])),
      ),
    )
    .limit(limit)
    .execute();
}

/** How many of a notebook's ready chunks can be found by meaning with `model`. */
export async function embeddingCoverage(db: Executor, notebookId: string, model: string | null) {
  const row = await db
    .selectFrom('document_chunks')
    .innerJoin('sources', 'sources.id', 'document_chunks.source_id')
    .select((eb) => [
      eb.fn.countAll<string>().as('total'),
      eb.fn.count<string>('document_chunks.id').filterWhere('document_chunks.embedding_model', '=', model ?? '').as('embedded'),
    ])
    .where('document_chunks.notebook_id', '=', notebookId)
    .where('sources.status', '=', 'ready')
    .executeTakeFirstOrThrow();
  return { total: Number(row.total), embedded: Number(row.embedded) };
}

export interface SearchHit {
  id: string;
  rank: number;
}

/** Best word matches in a notebook (English stemming; the learner's words are parsed, never executed). */
export async function keywordSearch(db: Executor, notebookId: string, query: string, limit: number): Promise<SearchHit[]> {
  const { rows } = await sql<{ id: string }>`
    select c.id
    from public.document_chunks c
    join public.sources s on s.id = c.source_id and s.status = 'ready'
    where c.notebook_id = ${notebookId}
      and c.tsv @@ websearch_to_tsquery('english', ${query})
    order by ts_rank_cd(c.tsv, websearch_to_tsquery('english', ${query}), 32) desc, c.id
    limit ${limit}`.execute(db);
  return rows.map((r, i) => ({ id: r.id, rank: i + 1 }));
}

/** Nearest passages by cosine distance, exact within the notebook. */
export async function vectorSearch(db: Executor, notebookId: string, vector: number[], model: string, limit: number): Promise<SearchHit[]> {
  const literal = `[${vector.join(',')}]`;
  const { rows } = await sql<{ id: string }>`
    select c.id
    from public.document_chunks c
    join public.sources s on s.id = c.source_id and s.status = 'ready'
    where c.notebook_id = ${notebookId}
      and c.embedding_model = ${model}
      and c.embedding is not null
    order by c.embedding operator(extensions.<=>) ${literal}::extensions.vector, c.id
    limit ${limit}`.execute(db);
  return rows.map((r, i) => ({ id: r.id, rank: i + 1 }));
}

export async function chunksForResults(db: Executor, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .selectFrom('document_chunks')
    .innerJoin('sources', 'sources.id', 'document_chunks.source_id')
    .select([
      'document_chunks.id',
      'document_chunks.source_id',
      'document_chunks.text',
      'document_chunks.page_start',
      'document_chunks.page_end',
      'document_chunks.heading_path',
      'document_chunks.char_start',
      'sources.title as source_title',
      'sources.kind as source_kind',
    ])
    .where('document_chunks.id', 'in', ids)
    .execute();
}

// ---------------------------------------------------------------------------------------------
// Questions answered from sources (R3, D-036). One conversation per notebook.

const RESEARCH_MESSAGE_COLUMNS = ['id', 'role', 'content', 'mode', 'status', 'feedback', 'passage_count', 'dropped_citations', 'created_at'] as const;

/** Locks the notebook row so only one answer can start at a time. */
export async function lockNotebook(db: Executor, notebookId: string) {
  await db.selectFrom('notebooks').select('id').where('id', '=', notebookId).forUpdate().executeTakeFirst();
}

/** The newest `limit` messages of a notebook's conversation, oldest first. */
export async function listResearchMessages(db: Executor, notebookId: string, limit = 100) {
  const rows = await db
    .selectFrom('research_messages')
    .select(RESEARCH_MESSAGE_COLUMNS)
    .where('notebook_id', '=', notebookId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();
  return rows.reverse();
}

export async function countResearchMessages(db: Executor, notebookId: string) {
  const row = await db.selectFrom('research_messages').select((eb) => eb.fn.countAll<string>().as('n')).where('notebook_id', '=', notebookId).executeTakeFirst();
  return Number(row?.n ?? 0);
}

export async function citationsForMessages(db: Executor, messageIds: string[]) {
  if (messageIds.length === 0) return [];
  return db
    .selectFrom('research_citations')
    .select(['message_id', 'ordinal', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
    .where('message_id', 'in', messageIds)
    .orderBy('message_id')
    .orderBy('ordinal')
    .execute();
}

/** An answer still being written, if it started less than `staleAfterSec` seconds ago. */
export async function activeResearchReply(db: Executor, notebookId: string, staleAfterSec: number) {
  return db
    .selectFrom('research_messages')
    .select(['id'])
    .where('notebook_id', '=', notebookId)
    .where('status', '=', 'streaming')
    .where('created_at', '>', sql<Date>`now() - make_interval(secs => ${staleAfterSec})`)
    .executeTakeFirst();
}

export async function failStaleResearchReplies(db: Executor, notebookId: string, staleAfterSec: number) {
  await db
    .updateTable('research_messages')
    .set({ status: 'failed' })
    .where('notebook_id', '=', notebookId)
    .where('status', '=', 'streaming')
    .where('created_at', '<=', sql<Date>`now() - make_interval(secs => ${staleAfterSec})`)
    .execute();
}

/** Stores the question and an empty answer that streams in. */
export async function startResearchTurn(
  db: Executor,
  input: { notebookId: string; userId: string; content: string; mode: ResearchModeValue; promptId: string; promptVersion: number; passageCount: number },
) {
  const user = await db
    .insertInto('research_messages')
    .values({ notebook_id: input.notebookId, user_id: input.userId, role: 'user', content: input.content, mode: input.mode, status: 'complete' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const assistant = await db
    .insertInto('research_messages')
    .values({
      notebook_id: input.notebookId,
      user_id: input.userId,
      role: 'assistant',
      mode: input.mode,
      status: 'streaming',
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
      passage_count: input.passageCount,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db.updateTable('notebooks').set({ updated_at: sql`now()` }).where('id', '=', input.notebookId).execute();
  return { userMessageId: user.id, assistantMessageId: assistant.id };
}

export async function writePartialResearchReply(db: Executor, messageId: string, content: string) {
  await db.updateTable('research_messages').set({ content }).where('id', '=', messageId).where('status', '=', 'streaming').execute();
}

export interface CitationInput {
  ordinal: number;
  sourceId: string;
  chunkId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  charStart: number;
  charEnd: number;
  quote: string;
}

/** Finishes an answer and stores its citations. False if it was no longer streaming. */
export async function finishResearchReply(
  db: Executor,
  messageId: string,
  userId: string,
  input: {
    content: string;
    status: 'complete' | 'stopped' | 'failed';
    model: string | null;
    inputTokens: number | null;
    outputTokens: number | null;
    droppedCitations: number | null;
    citations: CitationInput[];
  },
) {
  const row = await db
    .updateTable('research_messages')
    .set({
      content: input.content,
      status: input.status,
      model: input.model,
      input_tokens: input.inputTokens,
      output_tokens: input.outputTokens,
      dropped_citations: input.droppedCitations,
    })
    .where('id', '=', messageId)
    .where('status', '=', 'streaming')
    .returning('id')
    .executeTakeFirst();
  if (!row) return false;
  if (input.citations.length > 0) {
    // A source removed while the answer was written: keep the citation as text, without links.
    const live = new Set(
      (await db.selectFrom('document_chunks').select('id').where('id', 'in', input.citations.map((c) => c.chunkId)).execute()).map((r) => r.id),
    );
    await db
      .insertInto('research_citations')
      .values(
        input.citations.map((c) => ({
          message_id: messageId,
          user_id: userId,
          ordinal: c.ordinal,
          source_id: live.has(c.chunkId) ? c.sourceId : null,
          chunk_id: live.has(c.chunkId) ? c.chunkId : null,
          source_title: c.sourceTitle.slice(0, 300),
          page_start: c.pageStart,
          page_end: c.pageEnd,
          char_start: c.charStart,
          char_end: c.charEnd,
          quote: c.quote.slice(0, 4000),
        })),
      )
      .execute();
  }
  return true;
}

/** Rates an answer. Runs as the learner: RLS limits it to their own finished answers. */
export async function setResearchFeedback(db: Executor, messageId: string, feedback: -1 | 1 | null) {
  const row = await db.updateTable('research_messages').set({ feedback }).where('id', '=', messageId).returning('id').executeTakeFirst();
  return Boolean(row);
}

/** "Clear conversation". Runs as the learner. */
export async function clearResearchConversation(db: Executor, notebookId: string) {
  await db.deleteFrom('research_messages').where('notebook_id', '=', notebookId).execute();
}
