import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TABLE_COLUMNS, userExport, type Db } from '../src';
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
      where table_schema = 'public' and column_name in ('user_id', 'owner_id')`.execute(db);
    const covered = new Set<string>([...userExport.EXPORTED_USER_TABLES, ...Object.keys(userExport.NON_EXPORTED_USER_TABLES)]);
    expect(rows.map((r) => r.table_name).filter((t) => !covered.has(t))).toEqual([]);
  });

  it('the hand-written Kysely types match the live columns of every table (D-017)', async () => {
    const { rows } = await sql<{ table_name: string; column_name: string }>`
      select table_name, column_name from information_schema.columns where table_schema = 'public'`.execute(db);
    const live = new Map<string, Set<string>>();
    for (const r of rows) live.set(r.table_name, (live.get(r.table_name) ?? new Set()).add(r.column_name));
    const typed = Object.entries(TABLE_COLUMNS).filter(([t]) => !t.includes('.'));
    expect([...live.keys()].sort()).toEqual(typed.map(([t]) => t).sort());
    for (const [table, cols] of typed) {
      expect({ table, columns: [...(live.get(table) ?? [])].sort() }).toEqual({ table, columns: [...cols].sort() });
    }
  });

  it('every foreign key to auth.users cascades or nulls on delete (account deletion works)', async () => {
    const { rows } = await sql<{ conname: string; confdeltype: string }>`
      select conname, confdeltype from pg_constraint
      where contype = 'f' and confrelid = 'auth.users'::regclass`.execute(db);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !['c', 'n'].includes(r.confdeltype))).toEqual([]);
  });
});
