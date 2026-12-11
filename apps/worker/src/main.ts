import { AnthropicTextModel, VOYAGE_DEFAULT_MODEL, VoyageEmbedder } from '@lumen/ai';
import { SupabaseBlobStore, type ServiceContext } from '@lumen/core';
import { JOB_HANDLERS, enqueueMissingEmbeddings } from '@lumen/core/jobs';
import { createDb } from '@lumen/db';
import pg from 'pg';
import { loadEnv } from './env';
import { startWorker } from './worker';

const env = loadEnv();
const log = (event: string, detail: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), worker: env.WORKER_ID, event, ...detail }));

if (!env.ANTHROPIC_API_KEY) log('worker.ai_disabled', { note: 'ANTHROPIC_API_KEY is not set; AI jobs will fail with a clear message.' });

// The web app's .env.local names the URL NEXT_PUBLIC_SUPABASE_URL; accept it for local development.
const storageUrl = env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const blobs = storageUrl && env.SUPABASE_SERVICE_ROLE_KEY ? new SupabaseBlobStore({ url: storageUrl, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY, bucket: 'sources' }) : null;
if (!blobs) log('worker.storage_disabled', { note: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set; source ingestion will fail with a clear message.' });

const embeddingModel = env.VOYAGE_MODEL ?? VOYAGE_DEFAULT_MODEL;
if (!env.VOYAGE_API_KEY) log('worker.embeddings_disabled', { note: 'VOYAGE_API_KEY is not set; Research Lab search will match words only.' });

const db = createDb({ connectionString: env.DATABASE_URL, max: env.WORKER_CONCURRENCY + 2 });
const ctx: ServiceContext = {
  db,
  createTextModel: env.ANTHROPIC_API_KEY ? (observer) => new AnthropicTextModel({ apiKey: env.ANTHROPIC_API_KEY!, observer }) : null,
  now: () => new Date(),
  blobs,
  embedder: env.VOYAGE_API_KEY ? { model: embeddingModel, create: (observer) => new VoyageEmbedder({ apiKey: env.VOYAGE_API_KEY!, model: embeddingModel, observer }) } : null,
};

// Sources added before the key was set, after a model change, or paused by a budget get indexed now.
enqueueMissingEmbeddings(ctx)
  .then((queued) => queued > 0 && log('worker.embeddings_backfill', { queued, model: embeddingModel }))
  .catch((error) => log('worker.embeddings_backfill_failed', { error: String(error) }));

const worker = await startWorker({
  ctx,
  handlers: JOB_HANDLERS,
  workerId: env.WORKER_ID,
  concurrency: env.WORKER_CONCURRENCY,
  pollMs: env.WORKER_POLL_MS,
  listenClient: () => new pg.Client({ connectionString: env.DATABASE_URL }),
  log,
});

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    if (stopping) process.exit(1);
    stopping = true;
    log('worker.stopping', { signal });
    await worker.stop();
    await db.destroy();
    log('worker.stopped');
    process.exit(0);
  });
}
