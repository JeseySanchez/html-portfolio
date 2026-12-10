import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let aliceGoalId: string;

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  const goal = await asUser(db, alice, (tx) =>
    tx.insertInto('learning_goals').values({ user_id: alice, title: 'Learn statistics', current_level: 0, target_level: 3 }).returning('id').executeTakeFirstOrThrow(),
  );
  aliceGoalId = goal.id;
  await db.insertInto('ai_requests').values({ user_id: alice, feature: 'test', provider: 'test', model: 'm', prompt_id: 'p', prompt_version: 1, status: 'ok' }).execute();
});
afterAll(() => db.destroy());

describe('sign-up bootstrap', () => {
  it('creates a profile and default preferences for each new auth user', async () => {
    const profile = await asUser(db, alice, (tx) => tx.selectFrom('profiles').selectAll().executeTakeFirst());
    const prefs = await asUser(db, alice, (tx) => tx.selectFrom('learning_preferences').selectAll().executeTakeFirst());
    expect(profile?.user_id).toBe(alice);
    expect(profile?.onboarded_at).toBeNull();
    expect(prefs?.explanation_style).toBe('balanced');
    expect(prefs?.desired_retention).toBe(0.9);
  });
});

describe('row-level security isolation', () => {
  it('each user sees only their own profile, preferences, goals and ledger rows', async () => {
    for (const table of ['profiles', 'learning_preferences', 'learning_goals', 'ai_requests'] as const) {
      const rows = await asUser(db, bob, (tx) => tx.selectFrom(table).select('user_id').execute());
      expect(rows.every((r) => r.user_id === bob), `${table} leaked rows`).toBe(true);
    }
    const goals = await asUser(db, bob, (tx) => tx.selectFrom('learning_goals').selectAll().execute());
    expect(goals).toHaveLength(0);
  });

  it("prevents updating or deleting another user's goal", async () => {
    const updated = await asUser(db, bob, (tx) =>
      tx.updateTable('learning_goals').set({ title: 'hijacked' }).where('id', '=', aliceGoalId).executeTakeFirst(),
    );
    expect(Number(updated.numUpdatedRows)).toBe(0);
    const deleted = await asUser(db, bob, (tx) => tx.deleteFrom('learning_goals').where('id', '=', aliceGoalId).executeTakeFirst());
    expect(Number(deleted.numDeletedRows)).toBe(0);
    const goal = await db.selectFrom('learning_goals').select('title').where('id', '=', aliceGoalId).executeTakeFirstOrThrow();
    expect(goal.title).toBe('Learn statistics');
  });

  it('prevents inserting rows on behalf of another user', async () => {
    await expect(
      asUser(db, bob, (tx) => tx.insertInto('learning_goals').values({ user_id: alice, title: 'Injected goal', current_level: 0, target_level: 1 }).execute()),
    ).rejects.toThrow(/row-level security/);
  });

  it('blocks client writes to service-only tables (ledger, quotas, rate limits, audit)', async () => {
    await expect(
      asUser(db, bob, (tx) => tx.insertInto('ai_requests').values({ user_id: bob, feature: 'x', provider: 'x', model: 'x', prompt_id: 'x', prompt_version: 1, status: 'ok' }).execute()),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, bob, (tx) => tx.insertInto('usage_quotas').values({ user_id: bob, period_start: '2026-12-01', credits_limit: 999999 }).execute()),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, bob, (tx) => tx.selectFrom('rate_limit_buckets').selectAll().execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, bob, (tx) => tx.selectFrom('audit_log').selectAll().execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, bob, (tx) => sql`select public.consume_rate_limit(${bob}::uuid, 'x', 1, 1, 1)`.execute(tx))).rejects.toThrow(/permission denied/);
  });

  it('does not let users change protected profile columns', async () => {
    await expect(
      asUser(db, bob, (tx) => tx.updateTable('profiles').set({ user_id: alice } as never).where('user_id', '=', bob).execute()),
    ).rejects.toThrow(/permission denied/);
  });

  it('subjects catalogue is readable but not writable by users', async () => {
    const subjects = await asUser(db, bob, (tx) => tx.selectFrom('subjects').select('slug').execute());
    expect(subjects.length).toBeGreaterThanOrEqual(20);
    await expect(asUser(db, bob, (tx) => tx.insertInto('subjects').values({ slug: 'x', name: 'X' }).execute())).rejects.toThrow(/permission denied/);
  });

  it('anonymous role sees nothing', async () => {
    await expect(
      db.transaction().execute(async (tx) => {
        await sql`set local role anon`.execute(tx);
        return tx.selectFrom('profiles').selectAll().execute();
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it('rejects onboarding completion without an age attestation (constraint)', async () => {
    await expect(asUser(db, bob, (tx) => tx.updateTable('profiles').set({ onboarded_at: new Date() }).where('user_id', '=', bob).execute())).rejects.toThrow(/onboarded_requires_age/);
  });

  it('cascades all user data when the auth user is deleted', async () => {
    const carol = await createUser(db);
    await asUser(db, carol, (tx) => tx.insertInto('learning_goals').values({ user_id: carol, title: 'Temporary goal', current_level: 0, target_level: 1 }).execute());
    await db.deleteFrom('auth.users').where('id', '=', carol).execute();
    for (const table of ['profiles', 'learning_preferences', 'learning_goals'] as const) {
      const rows = await db.selectFrom(table).select('user_id').where('user_id', '=', carol).execute();
      expect(rows, table).toHaveLength(0);
    }
  });
});
