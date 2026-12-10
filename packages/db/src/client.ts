import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

// NUMERIC → number. Our numeric columns (costs, credits, scales) fit safely in a double.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number.parseFloat(value));
// DATE → 'YYYY-MM-DD' string. Calendar dates have no time zone; converting to Date would shift them.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type Db = Kysely<Database>;
export type Tx = Transaction<Database>;
/** Anything that can run queries: the root Db or a transaction. */
export type Executor = Db | Tx;

export interface CreateDbOptions {
  connectionString: string;
  max?: number;
}

export function createDb({ connectionString, max = 10 }: CreateDbOptions): Db {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000 });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction that is subject to row-level security as `userId`, exactly as a
 * Supabase client request authenticated with that user's JWT would be. Use this for every
 * user-initiated read and write. Authorization therefore never depends on application code alone.
 */
export async function asUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(userId)) throw new Error('asUser: invalid user id');
  return db.transaction().execute(async (tx) => {
    const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
    await sql`select set_config('request.jwt.claims', ${claims}, true), set_config('request.jwt.claim.sub', ${userId}, true)`.execute(tx);
    await sql`set local role authenticated`.execute(tx);
    return fn(tx);
  });
}

/**
 * Runs `fn` with the server's own privileges (bypasses RLS). Only for writes that users must not
 * be able to perform themselves (ledgers, quotas, learner-model state, D-013) and only after the
 * calling service has authorized the action.
 */
export async function asSystem<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction().execute(fn);
}
