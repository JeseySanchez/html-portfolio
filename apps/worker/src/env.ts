import { hostname } from 'node:os';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().startsWith('postgres'),
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** Storage for Research Lab sources. Without both, ingest jobs fail with a clear message. */
  SUPABASE_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** Embeddings for Research Lab search by meaning. Without it, search matches words only. */
  VOYAGE_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  VOYAGE_MODEL: z
    .string()
    .regex(/^[a-z0-9.-]{3,40}$/)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  WORKER_ID: z.string().min(1).max(100).default(`${hostname()}-${process.pid}`),
  /** Jobs run in parallel by this process. Each AI job holds one model request open for minutes. */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  /** Fallback poll interval when no NOTIFY arrives. */
  WORKER_POLL_MS: z.coerce.number().int().min(250).max(60_000).default(5_000),
});

export type WorkerEnv = z.output<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid worker environment: ${fields}`);
  }
  return parsed.data;
}
