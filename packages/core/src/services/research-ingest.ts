import { asSystem, jobs, research, type Tx } from '@lumen/db';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CHUNKING, RESEARCH, assemble, buildParts, chunkText, contentMatchesKind, embeddingInput, estimateTokens, packBatches, sniffKind, type SourceKind } from '../domain/research';
import { countWords } from '../domain/lessons';
import { ExtractionError, extract } from '../ingest/extract';
import { JobError, type JobHandler } from '../jobs/runner';
import { StorageError } from '../storage';
import { ServiceError, type ServiceContext } from './context';
import { assertWithinBudget, ledgerObserver } from './ai-usage';
import { EMBED_JOB } from './research';

/**
 * Worker handlers for the Research Lab (R1, D-034). Kept apart from `research.ts` so the web app
 * never loads the PDF and Word parsers.
 */

const ingestPayload = z.object({ sourceId: z.uuid() });

const MISMATCH: Record<SourceKind, string> = {
  pdf: 'This file isn’t a valid PDF, although its name ends in .pdf.',
  docx: 'This file isn’t a valid Word (.docx) document. Older .doc files need to be saved as .docx first.',
  txt: 'This file isn’t plain text. Upload it as PDF or Word, or paste its text.',
  md: 'This file isn’t plain text Markdown. Upload it as PDF or Word, or paste its text.',
  text: 'This text couldn’t be read.',
};

/** Checks, extracts, normalises and chunks one source, then marks it ready (or failed, with a reason). */
export const ingestSourceJob: JobHandler = async ({ ctx, job, progress }) => {
  const parsed = ingestPayload.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request is invalid.', false, 'bad ingest payload');
  const { sourceId } = parsed.data;

  const source = await asSystem(ctx.db, (tx) => research.getSourceById(tx, sourceId));
  // Removed while queued, or not this learner's: nothing to do.
  if (!source || source.user_id !== job.user_id) return { skipped: 'source_gone' };
  if (source.status === 'ready') return { skipped: 'already_ready' };

  const fail = async (message: string) => {
    await asSystem(ctx.db, (tx) => research.setSourceStatus(tx, sourceId, { status: 'failed', error: message.slice(0, 500) }));
    return { failed: message };
  };

  try {
    if (!ctx.blobs) throw new JobError('File processing isn’t set up on this server yet.', true, 'worker has no blob store');
    await asSystem(ctx.db, (tx) => research.setSourceStatus(tx, sourceId, { status: 'processing', from: ['pending', 'processing'] }));
    await progress(5, 'Reading the file');
    const bytes = await ctx.blobs.get(source.storage_path);
    if (!bytes) return fail('The file is missing from storage. Remove this source and add it again.');
    if (bytes.byteLength > RESEARCH.maxFileBytes) return fail('This file is larger than 25 MB. Split it into smaller files.');

    const kind = source.kind as SourceKind;
    if (kind !== 'text' && !contentMatchesKind(kind, sniffKind(bytes))) return fail(MISMATCH[kind]);

    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const duplicate = await asSystem(ctx.db, (tx) => research.findDuplicate(tx, source.notebook_id, sha256, sourceId));
    if (duplicate) return fail(`This file is already in the notebook as “${duplicate.title.slice(0, 100)}”.`);

    await progress(20, 'Extracting text');
    const extracted = await extract(kind, bytes);
    const doc = assemble(extracted.blocks, { paged: extracted.pages !== null, pageCount: extracted.pages ?? 0 });
    if (doc.text.length === 0) return fail('We found no text in this file.');
    if (doc.text.length > RESEARCH.maxTextChars) return fail('This file has more text than one source can hold. Split it into smaller files.');

    await progress(60, 'Splitting into passages');
    const chunks = chunkText(doc);
    const parts = buildParts(doc);
    const meta = {
      pages: extracted.pages,
      emptyPages: extracted.emptyPages,
      words: countWords(doc.text),
      chars: doc.text.length,
      chunks: chunks.length,
      parts: parts.length,
      chunking: CHUNKING.version,
      ...(extracted.title ? { documentTitle: extracted.title } : {}),
    };

    await progress(85, 'Saving');
    const saved = await asSystem(ctx.db, async (tx) => {
      // The source may have been removed while we worked; the insert would then fail on its foreign key.
      const still = await research.getSourceById(tx, sourceId);
      if (!still) return false;
      const ok = await research.saveIngest(tx, { sourceId, userId: source.user_id, notebookId: source.notebook_id, sha256, text: doc.text, parts, outline: doc.outline, meta, chunks });
      if (ok) await enqueueEmbed(ctx, tx, source.user_id, sourceId);
      return ok;
    });
    return saved ? { chunks: chunks.length, chars: doc.text.length } : { skipped: 'source_gone' };
  } catch (error) {
    if (error instanceof ExtractionError) return fail(error.userMessage);
    // A unique violation on (notebook_id, sha256): the same file finished in parallel.
    if (error instanceof Error && /sources_notebook_sha_key/.test(error.message)) return fail('This file is already in the notebook.');
    const lastAttempt = job.attempts >= job.max_attempts;
    if (lastAttempt) await fail(error instanceof JobError ? error.userMessage : 'We couldn’t process this file. Try again in a few minutes.');
    if (error instanceof StorageError) throw new JobError('We couldn’t reach file storage. Trying again shortly.', true, error.message);
    throw error;
  }
};

const purgePayload = z.object({ paths: z.array(z.string().min(1).max(200)).max(10_000).default([]), folder: z.string().uuid().nullable().default(null) });

/** Removes stored files whose rows are gone (left behind when Storage was unavailable). */
export const purgeStorageJob: JobHandler = async ({ ctx, job }) => {
  const parsed = purgePayload.safeParse(job.payload);
  if (!parsed.success) throw new JobError('Invalid purge request.', false, 'bad purge payload');
  if (!ctx.blobs) throw new JobError('File storage isn’t set up.', true, 'worker has no blob store');
  const { paths, folder } = parsed.data;
  try {
    if (paths.length) await ctx.blobs.remove(paths);
    if (folder) await ctx.blobs.removeFolder(folder);
  } catch (error) {
    throw new JobError('Storage unavailable.', true, error instanceof Error ? error.message : String(error));
  }
  return { removed: paths.length, folder };
};

const embedPayload = z.object({ sourceId: z.uuid() });

/** Queues search-by-meaning indexing for a source. No-op when no embedding model is configured. */
async function enqueueEmbed(ctx: ServiceContext, tx: Tx, userId: string, sourceId: string, key?: string) {
  if (!ctx.embedder) return;
  await jobs.enqueueJob(tx, {
    userId,
    kind: EMBED_JOB,
    payload: { sourceId },
    idempotencyKey: key ?? `embed:${sourceId}:${ctx.embedder.model}`,
    // Low provider rate limits make retries common; every attempt keeps the vectors already saved.
    maxAttempts: 8,
    targetId: sourceId,
  });
}

/**
 * Embeds a ready source's passages so they can be found by meaning (R2, D-035). Billed to the
 * learner like any AI request. Stops quietly at the monthly budget: the source stays searchable
 * by its words, and the worker's backfill finishes it later.
 */
export const embedSourceJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  const parsed = embedPayload.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request is invalid.', false, 'bad embed payload');
  if (!ctx.embedder) throw new JobError('Search by meaning isn’t set up on this server.', false, 'worker has no embedder');
  const { sourceId } = parsed.data;
  const source = await asSystem(ctx.db, (tx) => research.getSourceById(tx, sourceId));
  if (!source || source.user_id !== job.user_id) return { skipped: 'source_gone' };
  if (source.status !== 'ready') return { skipped: 'not_ready' };

  const { model } = ctx.embedder;
  const embedder = ctx.embedder.create(ledgerObserver(ctx, source.user_id));
  let embedded = 0;
  for (;;) {
    if (await cancelled()) return { cancelled: true, embedded };
    try {
      await assertWithinBudget(ctx, source.user_id);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'quota_exceeded') return { skipped: 'over_budget', embedded };
      throw error;
    }
    const pending = await asSystem(ctx.db, (tx) => research.chunksToEmbed(tx, sourceId, model, 256));
    if (pending.length === 0) break;
    for (const batch of packBatches(pending, (c) => estimateTokens(embeddingInput(c)))) {
      const { vectors } = await embedder.embed(batch.map(embeddingInput), 'document', 'source_embedding');
      await asSystem(ctx.db, (tx) => research.saveEmbeddings(tx, model, batch.map((c, i) => ({ id: c.id, vector: vectors[i]! }))));
      embedded += batch.length;
    }
    await progress(50, 'Indexing passages for search');
  }
  return { embedded, model };
};

/**
 * Queues indexing for ready sources that have passages without vectors from the current model:
 * sources added before an embedding key was set, after a model change, or stopped by the budget.
 * Run by the worker at start-up. Skips sources whose indexing is already queued or running.
 */
export async function enqueueMissingEmbeddings(ctx: ServiceContext, limit = 500): Promise<number> {
  const embedder = ctx.embedder;
  if (!embedder) return 0;
  const day = ctx.now().toISOString().slice(0, 10);
  return asSystem(ctx.db, async (tx) => {
    const sources = await research.sourcesNeedingEmbeddings(tx, embedder.model, limit);
    let queued = 0;
    for (const s of sources) {
      const latest = await jobs.latestJobForTarget(tx, s.user_id, EMBED_JOB, s.id);
      if (latest && (latest.status === 'queued' || latest.status === 'running')) continue;
      await enqueueEmbed(ctx, tx, s.user_id, s.id, `embed:${s.id}:${embedder.model}:backfill:${day}`);
      queued++;
    }
    return queued;
  });
}
