import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { createDb, type Db } from '../src';

export function testDb(): Db {
  return createDb({ connectionString: inject('databaseUrl'), max: 4 });
}

/** Inserts an auth user (what Supabase Auth does at sign-up). Triggers create profile + prefs. */
export async function createUser(db: Db, email = `${randomUUID()}@example.test`): Promise<string> {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email }).execute();
  return id;
}
