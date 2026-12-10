import { AiError } from '@lumen/ai';
import { jobs } from '@lumen/db';
import { ServiceError, type ServiceContext } from '../services/context';
import { aiFailureMessage } from '../services/ai-usage';

/** A failure with a message that is safe to show the learner. */
export class JobError extends Error {
  constructor(
    public readonly userMessage: string,
    public readonly retryable = false,
    internal?: string,
  ) {
    super(internal ?? userMessage);
    this.name = 'JobError';
  }
}

export interface JobContext {
  ctx: ServiceContext;
  job: jobs.ClaimedJob;
  /** Updates the progress bar and stage label the learner sees. */
  progress(percent: number, stage: string): Promise<void>;
  /** True if the learner cancelled the job; check before saving results. */
  cancelled(): Promise<boolean>;
}

export type JobHandler = (jc: JobContext) => Promise<Record<string, unknown>>;

export interface RunnerOptions {
  workerId: string;
  handlers: Record<string, JobHandler>;
  /** A running job whose lock is older than this is assumed abandoned and is retried. */
  lockTimeoutSeconds?: number;
  heartbeatMs?: number;
  /** Base delay for retries; doubles each attempt. */
  retryBaseMs?: number;
  log?: (event: string, detail: Record<string, unknown>) => void;
}

export type RunResult = { status: 'idle' } | { status: 'succeeded' | 'retrying' | 'failed' | 'lost'; jobId: string; kind: string };

const GENERIC_FAILURE = 'Something went wrong while preparing this. Please try again.';

/** Claims and runs at most one job. Returns 'idle' when there was nothing to do. */
export async function runNextJob(ctx: ServiceContext, opts: RunnerOptions): Promise<RunResult> {
  const lockTimeoutSeconds = opts.lockTimeoutSeconds ?? 600;
  const log = opts.log ?? (() => {});
  const job = await jobs.claimNextJob(ctx.db, { workerId: opts.workerId, kinds: Object.keys(opts.handlers), lockTimeoutSeconds });
  if (!job) return { status: 'idle' };
  const handler = opts.handlers[job.kind]!;
  log('job.started', { jobId: job.id, kind: job.kind, attempt: job.attempts });

  const beat = setInterval(() => {
    jobs.heartbeat(ctx.db, job.id, opts.workerId).catch((error) => log('job.heartbeat_failed', { jobId: job.id, error: String(error) }));
  }, opts.heartbeatMs ?? 30_000);
  beat.unref?.();

  try {
    const result = await handler({
      ctx,
      job,
      progress: async (percent, stage) => {
        await jobs.reportProgress(ctx.db, job.id, opts.workerId, percent, stage);
      },
      cancelled: () => jobs.isCancelled(ctx.db, job.id),
    });
    const done = await jobs.completeJob(ctx.db, job.id, opts.workerId, result);
    log(done ? 'job.succeeded' : 'job.lost', { jobId: job.id, kind: job.kind });
    return { status: done ? 'succeeded' : 'lost', jobId: job.id, kind: job.kind };
  } catch (error) {
    const { userMessage, retryable } = describeFailure(error);
    const delay = (opts.retryBaseMs ?? 30_000) * 2 ** Math.max(0, job.attempts - 1) * (0.8 + Math.random() * 0.4);
    const outcome = await jobs.failJob(ctx.db, job.id, opts.workerId, {
      userMessage,
      internalError: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      retryable,
      retryDelayMs: delay,
    });
    log(`job.${outcome}`, { jobId: job.id, kind: job.kind, error: error instanceof Error ? error.message : String(error) });
    return { status: outcome, jobId: job.id, kind: job.kind };
  } finally {
    clearInterval(beat);
  }
}

function describeFailure(error: unknown): { userMessage: string; retryable: boolean } {
  if (error instanceof JobError) return { userMessage: error.userMessage, retryable: error.retryable };
  if (error instanceof AiError) return { userMessage: aiFailureMessage(error, 'your learning path'), retryable: error.retryable || error.code === 'invalid_output' };
  if (error instanceof ServiceError) return { userMessage: error.message, retryable: false };
  // Unknown errors (e.g. a dropped database connection) are usually transient.
  return { userMessage: GENERIC_FAILURE, retryable: true };
}
