import { AiError } from '@lumen/ai';
import { asSystem, asUser, jobs, ops, research, type Tx } from '@lumen/db';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CONTENT_TYPES,
  KIND_LABELS,
  RESEARCH,
  SEARCH,
  buildSnippet,
  fuseRankings,
  kindFromFileName,
  queryTerms,
  type MatchKind,
  type Snippet,
  normalizeText,
  partIndexAt,
  titleFromFileName,
  type OutlineEntry,
  type Part,
  type SourceKind,
} from '../domain/research';
import { RATE_LIMITS } from '../domain/usage';
import type { BlobStore } from '../storage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid } from './lessons';
import { assertWithinBudget, ledgerObserver } from './ai-usage';

/**
 * Research Lab notebooks and sources (R1, D-034). Files go from the browser straight to private
 * Storage through a signed upload URL; the worker then checks, extracts and chunks them
 * (`research-ingest.ts`). Every write runs as the system after an ownership check here.
 */

export const INGEST_JOB = 'source.ingest';
export const PURGE_JOB = 'storage.purge';
export const EMBED_JOB = 'source.embed';

const NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
const SOURCE_NOT_FOUND = 'This source doesn’t exist or isn’t yours.';
const STORAGE_OFF = 'Adding sources isn’t available right now: file storage isn’t set up on this server.';

const notebookSchema = z.object({
  title: z.string().trim().min(1, 'Give the notebook a title.').max(120, 'Keep the title under 120 characters.'),
  description: z
    .string()
    .trim()
    .max(1000, 'Keep the description under 1,000 characters.')
    .optional()
    .transform((v) => (v ? v : null)),
});

const uploadSchema = z.object({
  fileName: z.string().trim().min(1, 'Choose a file.').max(255, 'This file name is too long. Rename the file and try again.'),
  bytes: z.number().int().min(1, 'This file is empty.'),
});

const pasteSchema = z.object({
  title: z.string().trim().min(1, 'Give the text a title.').max(200, 'Keep the title under 200 characters.'),
  text: z
    .string()
    .max(RESEARCH.maxPastedChars * 2, 'This text is too long.')
    .transform((v) => normalizeText(v))
    .pipe(
      z
        .string()
        .min(20, 'Paste at least a sentence or two.')
        .max(RESEARCH.maxPastedChars, `Paste at most ${RESEARCH.maxPastedChars.toLocaleString('en')} characters at a time.`),
    ),
});

const renameSchema = z.object({ title: z.string().trim().min(1, 'Give the source a title.').max(200, 'Keep the title under 200 characters.') });

function blobsOf(ctx: ServiceContext): BlobStore {
  if (!ctx.blobs) throw new ServiceError('conflict', STORAGE_OFF);
  return ctx.blobs;
}

const storagePath = (userId: string, sourceId: string) => `${userId}/${sourceId}`;

// ---------------------------------------------------------------------------
// Notebooks

export async function listNotebooks(ctx: ServiceContext, userId: string) {
  const rows = await asUser(ctx.db, userId, (tx) => research.listNotebooks(tx, userId));
  return {
    notebooks: rows.map((n) => ({
      id: n.id,
      title: n.title,
      description: n.description,
      sourceCount: n.source_count,
      readyCount: n.ready_count,
      bytes: n.bytes,
      updatedAt: n.updated_at.toISOString(),
    })),
    limit: RESEARCH.maxNotebooks,
  };
}
export type NotebooksView = Awaited<ReturnType<typeof listNotebooks>>;

export async function createNotebook(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = notebookSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  return asSystem(ctx.db, async (tx) => {
    await research.lockLearner(tx, userId);
    if ((await research.countNotebooks(tx, userId)) >= RESEARCH.maxNotebooks) {
      throw new ServiceError('conflict', `You have ${RESEARCH.maxNotebooks} notebooks, the most you can have. Delete one to make another.`);
    }
    const row = await research.createNotebook(tx, userId, parsed.data);
    return { id: row.id };
  });
}

export async function updateNotebook(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const parsed = notebookSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const ok = await asSystem(ctx.db, (tx) => research.updateNotebook(tx, userId, notebookId, parsed.data));
  if (!ok) throw new ServiceError('not_found', NOT_FOUND);
}

/** Deletes a notebook with its sources and their files. */
export async function deleteNotebook(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  const paths = await asSystem(ctx.db, (tx) => research.deleteNotebook(tx, userId, notebookId));
  if (!paths) throw new ServiceError('not_found', NOT_FOUND);
  await purge(ctx, { paths });
}

// ---------------------------------------------------------------------------
// Notebook page

export type SourceDisplayStatus = 'uploading' | 'interrupted' | 'pending' | 'processing' | 'ready' | 'failed';

function displayStatus(status: string, createdAt: Date, now: Date): SourceDisplayStatus {
  if (status === 'uploading') return now.getTime() - createdAt.getTime() > RESEARCH.uploadExpiryMinutes * 60_000 ? 'interrupted' : 'uploading';
  return status as SourceDisplayStatus;
}

function sourceMeta(meta: unknown) {
  const m = (meta ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return { pages: num(m.pages), words: num(m.words), chunks: num(m.chunks), emptyPages: num(m.emptyPages) };
}

async function sourceRows(tx: Tx, userId: string, notebookId: string, now: Date) {
  const rows = await research.listSources(tx, userId, notebookId);
  const open = rows.filter((r) => r.status === 'pending' || r.status === 'processing');
  const progress = new Map<string, { progress: number; stage: string | null }>();
  for (const r of open) {
    const job = await jobs.latestJobForTarget(tx, userId, INGEST_JOB, r.id);
    if (job) progress.set(r.id, { progress: job.progress, stage: job.stage });
  }
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as SourceKind,
    kindLabel: KIND_LABELS[r.kind as SourceKind],
    title: r.title,
    fileName: r.file_name,
    bytes: r.bytes,
    status: displayStatus(r.status, r.created_at, now),
    error: r.error,
    progress: progress.get(r.id)?.progress ?? null,
    stage: progress.get(r.id)?.stage ?? null,
    ...sourceMeta(r.meta),
    createdAt: r.created_at.toISOString(),
  }));
}
export type SourceRowView = Awaited<ReturnType<typeof sourceRows>>[number];

export async function getNotebook(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOT_FOUND);
    const sources = await sourceRows(tx, userId, notebookId, now);
    const usedBytes = await research.userBytes(tx, userId);
    return {
      notebook: { id: notebook.id, title: notebook.title, description: notebook.description, updatedAt: notebook.updated_at.toISOString() },
      sources,
      limits: {
        sources: RESEARCH.maxSourcesPerNotebook,
        fileBytes: RESEARCH.maxFileBytes,
        pages: RESEARCH.maxPages,
        learnerBytes: RESEARCH.maxBytesPerLearner,
        pastedChars: RESEARCH.maxPastedChars,
      },
      usedBytes,
      uploadsEnabled: Boolean(ctx.blobs),
    };
  });
}
export type NotebookView = Awaited<ReturnType<typeof getNotebook>>;

/** The live status of a notebook's sources, for polling while some are being processed. */
export async function getSourceStatuses(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  const now = ctx.now();
  return asUser(ctx.db, userId, async (tx) => {
    if (!(await research.getNotebook(tx, userId, notebookId))) throw new ServiceError('not_found', NOT_FOUND);
    return sourceRows(tx, userId, notebookId, now);
  });
}

// ---------------------------------------------------------------------------
// Adding sources

async function checkRoom(tx: Tx, userId: string, notebookId: string, bytes: number) {
  await research.lockLearner(tx, userId);
  if (!(await research.getNotebook(tx, userId, notebookId))) throw new ServiceError('not_found', NOT_FOUND);
  if ((await research.countSources(tx, notebookId)) >= RESEARCH.maxSourcesPerNotebook) {
    throw new ServiceError('conflict', `This notebook has ${RESEARCH.maxSourcesPerNotebook} sources, the most it can hold. Remove one, or start another notebook.`);
  }
  if ((await research.userBytes(tx, userId)) + bytes > RESEARCH.maxBytesPerLearner) {
    throw new ServiceError('conflict', 'Your sources use all of your 1 GB of storage. Remove some to add more.');
  }
}

async function consumeIngest(ctx: ServiceContext, userId: string) {
  const allowed = await ops.consumeRateLimit(ctx.db, { userId, action: 'source_ingest', ...RATE_LIMITS.source_ingest });
  if (!allowed) throw new ServiceError('rate_limited', 'You have added many sources today. Please try again tomorrow.');
}

/**
 * Step 1 of a file upload: checks the file's name, size and the learner's limits, records the
 * source and returns a one-time URL the browser sends the file to.
 */
export async function startUpload(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const blobs = blobsOf(ctx);
  const parsed = uploadSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const { fileName, bytes } = parsed.data;
  const kind = kindFromFileName(fileName);
  if (!kind) throw new ServiceError('validation', `“${fileName.slice(0, 80)}” isn’t a type Lumen can read. Add PDF, Word (.docx), text or Markdown files.`, { file: ['Unsupported file type.'] });
  if (bytes > RESEARCH.maxFileBytes) throw new ServiceError('validation', `“${fileName.slice(0, 80)}” is larger than 25 MB. Split it into smaller files.`, { file: ['File too large.'] });

  await consumeIngest(ctx, userId);
  const id = randomUUID();
  const path = storagePath(userId, id);
  await asSystem(ctx.db, async (tx) => {
    await checkRoom(tx, userId, notebookId, bytes);
    await research.insertSource(tx, { id, notebookId, userId, kind, title: titleFromFileName(fileName), fileName, storagePath: path, bytes, status: 'uploading' });
  });
  try {
    return { sourceId: id, uploadUrl: await blobs.createUploadUrl(path), contentType: CONTENT_TYPES[kind] };
  } catch (error) {
    await asSystem(ctx.db, (tx) => research.deleteSource(tx, userId, id));
    throw error;
  }
}

/** Step 2: the browser has sent the file; check it arrived and queue it for processing. */
export async function finishUpload(ctx: ServiceContext, userId: string, sourceId: string) {
  assertUuid(sourceId);
  const blobs = blobsOf(ctx);
  const source = await asUser(ctx.db, userId, (tx) => research.getSource(tx, userId, sourceId));
  if (!source) throw new ServiceError('not_found', SOURCE_NOT_FOUND);
  if (source.status !== 'uploading') return { sourceId, status: source.status };
  const size = await blobs.size(source.storage_path);
  if (size === null) throw new ServiceError('conflict', 'The file didn’t arrive. Check your connection and try again.');
  if (size > RESEARCH.maxFileBytes) {
    await removeSource(ctx, userId, sourceId);
    throw new ServiceError('validation', 'This file is larger than 25 MB. Split it into smaller files.');
  }
  await asSystem(ctx.db, async (tx) => {
    if (await research.setSourceStatus(tx, sourceId, { status: 'pending', bytes: size, from: ['uploading'] })) {
      await enqueueIngest(tx, userId, sourceId);
      await research.touchNotebook(tx, source.notebook_id);
    }
  });
  return { sourceId, status: 'pending' as const };
}

async function enqueueIngest(tx: Tx, userId: string, sourceId: string, attempt = 'first') {
  await jobs.enqueueJob(tx, { userId, kind: INGEST_JOB, payload: { sourceId }, idempotencyKey: `ingest:${sourceId}:${attempt}`, maxAttempts: 3, targetId: sourceId });
}

/** Adds pasted text as a source. */
export async function addPastedText(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const blobs = blobsOf(ctx);
  const parsed = pasteSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const bytes = new TextEncoder().encode(parsed.data.text);
  await consumeIngest(ctx, userId);
  const id = randomUUID();
  const path = storagePath(userId, id);
  // Check the limits before storing anything, then store, then record.
  await asSystem(ctx.db, (tx) => checkRoom(tx, userId, notebookId, bytes.byteLength));
  await blobs.put(path, bytes, CONTENT_TYPES.text);
  try {
    await asSystem(ctx.db, async (tx) => {
      await checkRoom(tx, userId, notebookId, bytes.byteLength);
      await research.insertSource(tx, { id, notebookId, userId, kind: 'text', title: parsed.data.title, fileName: null, storagePath: path, bytes: bytes.byteLength, status: 'pending' });
      await enqueueIngest(tx, userId, id);
      await research.touchNotebook(tx, notebookId);
    });
  } catch (error) {
    await blobs.remove([path]).catch(() => {});
    throw error;
  }
  return { sourceId: id };
}

/** Processes a failed source again (for failures that may have been temporary). */
export async function retrySource(ctx: ServiceContext, userId: string, sourceId: string) {
  assertUuid(sourceId);
  const source = await asUser(ctx.db, userId, (tx) => research.getSource(tx, userId, sourceId));
  if (!source) throw new ServiceError('not_found', SOURCE_NOT_FOUND);
  if (source.status !== 'failed') throw new ServiceError('conflict', 'Only a source that failed can be tried again.');
  await consumeIngest(ctx, userId);
  await asSystem(ctx.db, async (tx) => {
    if (await research.setSourceStatus(tx, sourceId, { status: 'pending', from: ['failed'] })) await enqueueIngest(tx, userId, sourceId, randomUUID());
  });
}

export async function renameSource(ctx: ServiceContext, userId: string, sourceId: string, raw: unknown) {
  assertUuid(sourceId);
  const parsed = renameSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const ok = await asSystem(ctx.db, (tx) => research.renameSource(tx, userId, sourceId, parsed.data.title));
  if (!ok) throw new ServiceError('not_found', SOURCE_NOT_FOUND);
}

/** Removes a source, its text and chunks, and its file. */
export async function removeSource(ctx: ServiceContext, userId: string, sourceId: string) {
  assertUuid(sourceId);
  const removed = await asSystem(ctx.db, async (tx) => {
    const row = await research.deleteSource(tx, userId, sourceId);
    if (row) await research.touchNotebook(tx, row.notebook_id);
    return row;
  });
  if (!removed) throw new ServiceError('not_found', SOURCE_NOT_FOUND);
  await purge(ctx, { paths: [removed.storage_path] });
  return { notebookId: removed.notebook_id };
}

// ---------------------------------------------------------------------------
// Reading

const readerQuery = z.object({
  part: z.coerce.number().int().min(1).max(100_000).optional(),
  at: z.coerce.number().int().min(0).max(10_000_000).optional(),
  len: z.coerce.number().int().min(1).max(20_000).optional(),
});

/**
 * One part of a source (a page, or a section) for the reader. `at`/`len` select a passage to
 * highlight (character offsets into the whole text, as stored on chunks); the part containing it
 * is opened.
 */
export async function getReader(ctx: ServiceContext, userId: string, sourceId: string, rawQuery: unknown) {
  assertUuid(sourceId);
  const query = readerQuery.safeParse(rawQuery);
  const q = query.success ? query.data : {};
  return asUser(ctx.db, userId, async (tx) => {
    const source = await research.getSource(tx, userId, sourceId);
    if (!source) throw new ServiceError('not_found', SOURCE_NOT_FOUND);
    const notebook = await research.getNotebook(tx, userId, source.notebook_id);
    const head = {
      source: {
        id: source.id,
        title: source.title,
        kind: source.kind as SourceKind,
        kindLabel: KIND_LABELS[source.kind as SourceKind],
        fileName: source.file_name,
        bytes: source.bytes,
        status: source.status,
        ...sourceMeta(source.meta),
      },
      notebook: { id: source.notebook_id, title: notebook?.title ?? 'Notebook' },
    };
    if (source.status !== 'ready') return { ...head, ready: false as const };
    const layout = await research.getTextLayout(tx, sourceId);
    if (!layout) return { ...head, ready: false as const };
    const parts = (layout.parts as Part[]) ?? [];
    const outline = ((layout.outline as OutlineEntry[]) ?? []).slice(0, 300);
    if (parts.length === 0) return { ...head, ready: true as const, parts: 0, index: 0, part: null, text: '', highlight: null, outline: [], paged: false };
    let index = q.at !== undefined ? partIndexAt(parts, q.at) : Math.min(parts.length, q.part ?? 1) - 1;
    index = Math.max(0, Math.min(parts.length - 1, index));
    const part = parts[index]!;
    const text = (await research.getTextSlice(tx, sourceId, part.start, part.end)) ?? '';
    let highlight: { start: number; end: number } | null = null;
    if (q.at !== undefined) {
      const start = Math.max(0, q.at - part.start);
      const end = Math.min(text.length, start + (q.len ?? 400));
      if (end > start) highlight = { start, end };
    }
    return {
      ...head,
      ready: true as const,
      parts: parts.length,
      index,
      part: { page: part.page ?? null, title: part.title ?? null, start: part.start },
      text,
      highlight,
      // Outline entries with the part each one opens.
      outline: outline.map((o) => ({ title: o.title, level: o.level, part: partIndexAt(parts, o.start) + 1 })),
      paged: parts[0]!.page !== undefined,
    };
  });
}
export type ReaderView = Awaited<ReturnType<typeof getReader>>;

/** A short-lived link to download the original file. */
export async function getDownloadUrl(ctx: ServiceContext, userId: string, sourceId: string) {
  assertUuid(sourceId);
  const blobs = blobsOf(ctx);
  const source = await asUser(ctx.db, userId, (tx) => research.getSource(tx, userId, sourceId));
  if (!source || source.status === 'uploading') throw new ServiceError('not_found', SOURCE_NOT_FOUND);
  const name = source.file_name ?? `${source.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'source'}.txt`;
  return blobs.createDownloadUrl(source.storage_path, name, 300);
}

// ---------------------------------------------------------------------------
// Removing files

/**
 * Removes stored files now if possible; otherwise leaves a purge job (with no user, so it survives
 * account deletion) for the worker to retry.
 */
export async function purge(ctx: ServiceContext, target: { paths?: string[]; folder?: string }) {
  const paths = target.paths ?? [];
  if (paths.length === 0 && !target.folder) return;
  try {
    const blobs = blobsOf(ctx);
    if (paths.length) await blobs.remove(paths);
    if (target.folder) await blobs.removeFolder(target.folder);
  } catch {
    await asSystem(ctx.db, (tx) => jobs.enqueueJob(tx, { userId: null, kind: PURGE_JOB, payload: { paths, folder: target.folder ?? null }, maxAttempts: 10 }));
  }
}

/** For account deletion: every file the learner stored. */
export async function purgeLearnerFiles(ctx: ServiceContext, userId: string) {
  assertUuid(userId);
  await purge(ctx, { folder: userId });
}

// ---------------------------------------------------------------------------------------------
// Search (R2, D-035)

/** Why a search matched words only. */
export type MeaningNote = 'not_configured' | 'not_indexed' | 'over_budget' | 'unavailable' | null;

export interface SearchResult {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  sourceKind: SourceKind;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string[];
  snippet: Snippet;
  /** Offset and length in the source text of the snippet, for "Open at passage". */
  at: number;
  len: number;
  matchedBy: MatchKind[];
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  /** Passages in ready sources, and how many of them can be found by meaning. */
  coverage: { total: number; embedded: number };
  meaning: { used: boolean; note: MeaningNote };
}

const querySchema = z
  .string()
  .transform((v) => v.normalize('NFKC').replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(SEARCH.minQueryChars, 'Type at least two letters to search.')
      .max(SEARCH.maxQueryChars, `Keep the search under ${SEARCH.maxQueryChars} characters.`),
  );

/**
 * Retrieval shared by search and answers: words (all of them for search, any of the key terms for a
 * question) and meaning, fused. Reads run as the learner. Consumes no rate limit; callers do.
 */
export async function retrievePassages(ctx: ServiceContext, userId: string, notebookId: string, query: string, opts: { limit: number; anyWord: boolean }) {
  const model = ctx.embedder?.model ?? null;
  const terms = queryTerms(query);
  const wordQuery = opts.anyWord ? terms.join(' or ') : query;
  const { coverage, words } = await asUser(ctx.db, userId, async (tx) => {
    if (!(await research.getNotebook(tx, userId, notebookId))) throw new ServiceError('not_found', NOT_FOUND);
    return {
      coverage: await research.embeddingCoverage(tx, notebookId, model),
      words: wordQuery ? await research.keywordSearch(tx, notebookId, wordQuery, SEARCH.perListLimit) : [],
    };
  });

  let meaningHits: { id: string; rank: number }[] = [];
  let note: MeaningNote = null;
  if (!ctx.embedder || !model) note = 'not_configured';
  else if (coverage.embedded === 0) note = 'not_indexed';
  else {
    try {
      await assertWithinBudget(ctx, userId);
      const embedder = ctx.embedder.create(ledgerObserver(ctx, userId));
      const { vectors } = await embedder.embed([query], 'query', 'search_query_embedding');
      meaningHits = await asUser(ctx.db, userId, (tx) => research.vectorSearch(tx, notebookId, vectors[0]!, model, SEARCH.perListLimit));
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'quota_exceeded') note = 'over_budget';
      else if (error instanceof AiError) note = 'unavailable';
      else throw error;
    }
  }

  const fused = fuseRankings({ words, meaning: meaningHits }).slice(0, opts.limit);
  const rows = await asUser(ctx.db, userId, (tx) => research.chunksForResults(tx, fused.map((f) => f.id)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return { coverage, note, fused: fused.filter((f) => byId.has(f.id)), byId };
}

/**
 * Finds passages in one notebook by their words (Postgres full-text search) and, when an
 * embedding model is configured and the notebook is indexed, by meaning; the two rankings are
 * fused. Reads run as the learner, so row security limits them to their own sources.
 */
export async function searchNotebook(ctx: ServiceContext, userId: string, notebookId: string, rawQuery: string): Promise<SearchResponse> {
  assertUuid(notebookId);
  const parsed = querySchema.safeParse(rawQuery);
  if (!parsed.success) throw validationError(parsed.error.issues.map((i) => ({ ...i, path: ['q'] })));
  const query = parsed.data;
  if (!(await ops.consumeRateLimit(ctx.db, { userId, action: 'research_search', ...RATE_LIMITS.research_search }))) {
    throw new ServiceError('rate_limited', 'That’s a lot of searches in a short time. Wait a minute, then search again.');
  }

  const { coverage, note, fused, byId } = await retrievePassages(ctx, userId, notebookId, query, { limit: SEARCH.resultLimit, anyWord: false });
  const terms = queryTerms(query);
  const results: SearchResult[] = [];
  for (const hit of fused) {
    const row = byId.get(hit.id);
    if (!row) continue;
    const snippet = buildSnippet(row.text, terms);
    results.push({
      chunkId: row.id,
      sourceId: row.source_id,
      sourceTitle: row.source_title,
      sourceKind: row.source_kind as SourceKind,
      pageStart: row.page_start,
      pageEnd: row.page_end,
      headingPath: row.heading_path,
      snippet,
      at: row.char_start + snippet.start,
      len: snippet.text.length,
      matchedBy: hit.matchedBy,
    });
  }
  return { query, results, coverage, meaning: { used: note === null, note } };
}
