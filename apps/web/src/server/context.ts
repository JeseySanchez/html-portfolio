import 'server-only';
import { AnthropicTextModel } from '@lumen/ai';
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
  const apiKey = env().ANTHROPIC_API_KEY;
  return {
    blobs: blobStore(),
    db: db(),
    createTextModel: apiKey ? (observer) => new AnthropicTextModel({ apiKey, observer }) : null,
    now: () => new Date(),
  };
}

export function aiEnabled(): boolean {
  return Boolean(env().ANTHROPIC_API_KEY);
}
