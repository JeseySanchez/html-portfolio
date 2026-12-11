import 'server-only';
import { z } from 'zod';

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  DATABASE_URL: z.string().startsWith('postgres'),
  APP_URL: z.url().default('http://localhost:3000'),
  ANTHROPIC_API_KEY: z.string().optional().transform((v) => (v ? v : undefined)),
  VOYAGE_API_KEY: z.string().optional().transform((v) => (v ? v : undefined)),
  VOYAGE_MODEL: z
    .string()
    .regex(/^[a-z0-9.-]{3,40}$/)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  AUTH_GOOGLE_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type ServerEnv = z.output<typeof schema>;

let cached: ServerEnv | undefined;

/** Validated server environment. Fails loudly at first use if configuration is missing. */
export function env(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid server environment: ${fields}. See .env.example.`);
  }
  cached = parsed.data;
  return cached;
}
