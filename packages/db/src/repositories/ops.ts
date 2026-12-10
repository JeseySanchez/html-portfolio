import { sql } from 'kysely';
import type { Executor } from '../client';
import type { AiRequestsTable } from '../schema';
import type { Insertable } from 'kysely';

/** AI request ledger (service-written). */
export async function recordAiRequest(db: Executor, row: Insertable<AiRequestsTable>) {
  await db.insertInto('ai_requests').values(row).execute();
}

/** Atomic token-bucket check. Returns true if the action may proceed. */
export async function consumeRateLimit(
  db: Executor,
  params: { userId: string; action: string; capacity: number; refillPerSecond: number; cost?: number },
): Promise<boolean> {
  const { rows } = await sql<{ allowed: boolean }>`
    select public.consume_rate_limit(${params.userId}::uuid, ${params.action}, ${params.capacity}::float8,
      ${params.refillPerSecond}::float8, ${params.cost ?? 1}::float8) as allowed`.execute(db);
  return rows[0]?.allowed === true;
}

export async function getQuota(db: Executor, userId: string, periodStart: string) {
  return db
    .selectFrom('usage_quotas')
    .selectAll()
    .where('user_id', '=', userId)
    .where('period_start', '=', periodStart)
    .executeTakeFirst();
}

/** Adds spend to the period's quota row, creating it with `limit` when absent. Returns the new row. */
export async function addQuotaUsage(db: Executor, userId: string, periodStart: string, amount: number, limit: number) {
  return db
    .insertInto('usage_quotas')
    .values({ user_id: userId, period_start: periodStart, credits_used: amount, credits_limit: limit })
    .onConflict((oc) =>
      oc.columns(['user_id', 'period_start']).doUpdateSet({
        credits_used: sql`usage_quotas.credits_used + ${amount}`,
        updated_at: sql`now()`,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
}

export async function recordAudit(
  db: Executor,
  entry: { actorId: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> },
) {
  await db
    .insertInto('audit_log')
    .values({
      actor_id: entry.actorId,
      action: entry.action,
      target_type: entry.targetType ?? null,
      target_id: entry.targetId ?? null,
      meta: JSON.stringify(entry.meta ?? {}),
    })
    .execute();
}

export async function createDataRequest(db: Executor, userId: string, kind: 'export' | 'deletion') {
  return db.insertInto('data_requests').values({ user_id: userId, kind, status: 'processing', error: null }).returningAll().executeTakeFirstOrThrow();
}

export async function finishDataRequest(db: Executor, id: string, outcome: { ok: true } | { ok: false; error: string }) {
  await db
    .updateTable('data_requests')
    .set(outcome.ok ? { status: 'completed', completed_at: new Date() } : { status: 'failed', error: outcome.error, completed_at: new Date() })
    .where('id', '=', id)
    .execute();
}
