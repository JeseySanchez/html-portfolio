import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { userExport, type Db } from '../src';
import { testDb } from './helpers';

let db: Db;
beforeAll(() => {
  db = testDb();
});
afterAll(() => db.destroy());

describe('schema invariants', () => {
  it('every public table has row-level security enabled', async () => {
    const { rows } = await sql<{ relname: string }>`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`.execute(db);
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it('every user-keyed table is either exported or explicitly excluded from export', async () => {
    const { rows } = await sql<{ table_name: string }>`
      select distinct table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'user_id'`.execute(db);
    const covered = new Set<string>([...userExport.EXPORTED_USER_TABLES, ...Object.keys(userExport.NON_EXPORTED_USER_TABLES)]);
    expect(rows.map((r) => r.table_name).filter((t) => !covered.has(t))).toEqual([]);
  });

  it('every foreign key to auth.users cascades or nulls on delete (account deletion works)', async () => {
    const { rows } = await sql<{ conname: string; confdeltype: string }>`
      select conname, confdeltype from pg_constraint
      where contype = 'f' and confrelid = 'auth.users'::regclass`.execute(db);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !['c', 'n'].includes(r.confdeltype))).toEqual([]);
  });
});
