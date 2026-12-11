import 'server-only';
import { AnthropicTextModel, VOYAGE_DEFAULT_MODEL, VoyageEmbedder } from '@lumen/ai';
import { SupabaseBlobStore, type ServiceContext } from '@lumen/core';
import { db } from './db';
import { env } from './env';

let blobs: SupabaseBlobStore | undefined;

/** Private bucket for Research Lab sources, reached with the service role (server only). */
function blobStore() {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = env();
  blobs ??= new SupabaseBlobStore({ url: NEXT_PUBLIC_SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY, bucket: 'sources' });
  return blobs;
}

export function serviceContext(): ServiceContext {
  const { ANTHROPIC_API_KEY: apiKey, VOYAGE_API_KEY: voyageKey, VOYAGE_MODEL } = env();
  const model = VOYAGE_MODEL ?? VOYAGE_DEFAULT_MODEL;
  return {
    blobs: blobStore(),
    db: db(),
    createTextModel: apiKey ? (observer) => new AnthropicTextModel({ apiKey, observer }) : null,
    now: () => new Date(),
    // Query embeddings for search by meaning; the key stays on the server.
    embedder: voyageKey ? { model, create: (observer) => new VoyageEmbedder({ apiKey: voyageKey, model, observer }) } : null,
  };
}

export function aiEnabled(): boolean {
  return Boolean(env().ANTHROPIC_API_KEY);
}
