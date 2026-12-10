import { sql } from 'kysely';
import type { Executor } from '../client';
import type { JobStatus } from '../schema';

/**
 * Postgres-backed job queue (D-021). Jobs are claimed with FOR UPDATE SKIP LOCKED, so any number of
 * workers can poll safely. A job whose worker died is reclaimed once its lock is older than the
 * visibility timeout. All worker writes are guarded by `locked_by`, so a worker that lost its lock
 * cannot overwrite the result of the worker that took over.
 */

export interface EnqueueInput {
  userId: string | null;
  kind: string;
  payload: unknown;
  idempotencyKey?: string | null;
  maxAttempts?: number;
  runAt?: Date;
  /** The object the job is about (e.g. a lesson id), so its status can be found without reading payloads. */
  targetId?: string | null;
}

export async function enqueueJob(db: Executor, input: EnqueueInput) {
  const inserted = await db
    .insertInto('generation_jobs')
    .values({
      user_id: input.userId,
      kind: input.kind,
      payload: JSON.stringify(input.payload ?? {}),
      idempotency_key: input.idempotencyKey ?? null,
      max_attempts: input.maxAttempts ?? 3,
      target_id: input.targetId ?? null,
      ...(input.runAt ? { run_at: input.runAt } : {}),
    })
    .onConflict((oc) => oc.constraint('generation_jobs_idempotency_key').doNothing())
    .returning(['id', 'status'])
    .executeTakeFirst();
  if (inserted) return { id: inserted.id, created: true };
  // Same idempotency key: return the existing job instead of creating a duplicate.
  const existing = await db
    .selectFrom('generation_jobs')
    .select(['id'])
    .where('user_id', input.userId === null ? 'is' : '=', input.userId)
    .where('kind', '=', input.kind)
    .where('idempotency_key', '=', input.idempotencyKey ?? '')
    .executeTakeFirstOrThrow();
  return { id: existing.id, created: false };
}

export interface ClaimedJob {
  id: string;
  user_id: string | null;
  kind: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
}

export async function claimNextJob(db: Executor, opts: { workerId: string; kinds: string[]; lockTimeoutSeconds: number }): Promise<ClaimedJob | null> {
  if (opts.kinds.length === 0) return null;
  const { rows } = await sql<ClaimedJob>`
    update public.generation_jobs j
    set status = 'running', locked_at = now(), locked_by = ${opts.workerId}, attempts = j.attempts + 1,
        error_message = null
    where j.id = (
      select id from public.generation_jobs
      where kind in (${sql.join(opts.kinds)})
        and run_at <= now()
        and (status = 'queued'
             or (status = 'running' and locked_at < now() - make_interval(secs => ${opts.lockTimeoutSeconds})))
      order by run_at
      for update skip locked
      limit 1
    )
    returning j.id, j.user_id, j.kind, j.payload, j.attempts, j.max_attempts`.execute(db);
  return rows[0] ?? null;
}

/** Returns false if this worker no longer holds the job (it was reclaimed or cancelled). */
export async function reportProgress(db: Executor, jobId: string, workerId: string, progress: number, stage: string) {
  const res = await db
    .updateTable('generation_jobs')
    .set({ progress: Math.max(0, Math.min(100, Math.round(progress))), stage, locked_at: sql`now()` })
    .where('id', '=', jobId)
    .where('locked_by', '=', workerId)
    .where('status', '=', 'running')
    .executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

/** Keeps the lock fresh during long steps (e.g. a multi-minute AI call). */
export async function heartbeat(db: Executor, jobId: string, workerId: string) {
  const res = await db
    .updateTable('generation_jobs')
    .set({ locked_at: sql`now()` })
    .where('id', '=', jobId)
    .where('locked_by', '=', workerId)
    .where('status', '=', 'running')
    .executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export async function completeJob(db: Executor, jobId: string, workerId: string, resultRef: Record<string, unknown>) {
  const res = await db
    .updateTable('generation_jobs')
    .set({
      status: 'succeeded',
      progress: 100,
      stage: null,
      result_ref: JSON.stringify(resultRef),
      finished_at: sql`now()`,
      locked_at: null,
      locked_by: null,
    })
    .where('id', '=', jobId)
    .where('locked_by', '=', workerId)
    .where('status', '=', 'running')
    .executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export interface FailInput {
  userMessage: string;
  internalError: string;
  retryable: boolean;
  /** Delay before the next attempt, if one is allowed. */
  retryDelayMs: number;
}

/** Re-queues the job with a delay if it is retryable and has attempts left; otherwise fails it. */
export async function failJob(db: Executor, jobId: string, workerId: string, input: FailInput): Promise<'retrying' | 'failed' | 'lost'> {
  const { rows } = await sql<{ status: JobStatus }>`
    update public.generation_jobs
    set status = case when ${input.retryable} and attempts < max_attempts then 'queued' else 'failed' end,
        run_at = case when ${input.retryable} and attempts < max_attempts
                      then now() + make_interval(secs => ${input.retryDelayMs / 1000}) else run_at end,
        finished_at = case when ${input.retryable} and attempts < max_attempts then null else now() end,
        error_message = ${input.userMessage.slice(0, 500)},
        last_error = ${input.internalError.slice(0, 4000)},
        stage = null, locked_at = null, locked_by = null
    where id = ${jobId} and locked_by = ${workerId} and status = 'running'
    returning status`.execute(db);
  const status = rows[0]?.status;
  if (!status) return 'lost';
  return status === 'queued' ? 'retrying' : 'failed';
}

/** Cancels a job that has not started. Running jobs finish (their result is simply not used). */
export async function cancelQueuedJob(db: Executor, jobId: string, userId: string) {
  const res = await db
    .updateTable('generation_jobs')
    .set({ status: 'cancelled', finished_at: sql`now()` })
    .where('id', '=', jobId)
    .where('user_id', '=', userId)
    .where('status', '=', 'queued')
    .executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

/** True if the job was cancelled while running, so the worker should discard its result. */
export async function isCancelled(db: Executor, jobId: string) {
  const row = await db.selectFrom('generation_jobs').select('status').where('id', '=', jobId).executeTakeFirst();
  return row?.status === 'cancelled';
}

/** The user-visible columns (matches the column grant in the migration). */
const VISIBLE = ['id', 'kind', 'status', 'progress', 'stage', 'result_ref', 'error_message', 'target_id', 'created_at', 'updated_at', 'finished_at'] as const;

export async function getJob(db: Executor, jobId: string) {
  return db.selectFrom('generation_jobs').select(VISIBLE).where('id', '=', jobId).executeTakeFirst();
}

export async function listOpenJobs(db: Executor, userId: string, kind: string) {
  return db
    .selectFrom('generation_jobs')
    .select(VISIBLE)
    .where('user_id', '=', userId)
    .where('kind', '=', kind)
    .where('status', 'in', ['queued', 'running'])
    .orderBy('created_at', 'desc')
    .execute();
}

export async function listRecentJobs(db: Executor, userId: string, kind: string, limit = 10) {
  return db
    .selectFrom('generation_jobs')
    .select(VISIBLE)
    .where('user_id', '=', userId)
    .where('kind', '=', kind)
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute();
}

export async function getJobPayload(db: Executor, jobId: string) {
  return db.selectFrom('generation_jobs').select(['id', 'user_id', 'payload']).where('id', '=', jobId).executeTakeFirst();
}

/** The most recent job of a kind about one object (e.g. the latest generation of a lesson). */
export async function latestJobForTarget(db: Executor, userId: string, kind: string, targetId: string) {
  return db
    .selectFrom('generation_jobs')
    .select(VISIBLE)
    .where('user_id', '=', userId)
    .where('kind', '=', kind)
    .where('target_id', '=', targetId)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
}
