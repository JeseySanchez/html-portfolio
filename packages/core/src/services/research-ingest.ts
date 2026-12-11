import { asSystem, research } from '@lumen/db';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CHUNKING, RESEARCH, assemble, buildParts, chunkText, contentMatchesKind, sniffKind, type SourceKind } from '../domain/research';
import { countWords } from '../domain/lessons';
import { ExtractionError, extract } from '../ingest/extract';
import { JobError, type JobHandler } from '../jobs/runner';
import { StorageError } from '../storage';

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
      return research.saveIngest(tx, { sourceId, userId: source.user_id, sha256, text: doc.text, parts, outline: doc.outline, meta, chunks });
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
