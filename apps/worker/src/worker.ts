import type { ServiceContext } from '@lumen/core';
import { runNextJob, type JobHandler } from '@lumen/core/jobs';
import type pg from 'pg';

export interface WorkerOptions {
  ctx: ServiceContext;
  handlers: Record<string, JobHandler>;
  workerId: string;
  concurrency: number;
  pollMs: number;
  /** Creates a dedicated connection for LISTEN. Optional: without it the worker only polls. */
  listenClient?: () => pg.Client;
  log: (event: string, detail?: Record<string, unknown>) => void;
}

/**
 * Runs `concurrency` loops. Each loop processes jobs until the queue is empty, then sleeps until a
 * NOTIFY arrives or the poll interval passes. `stop()` lets in-flight jobs finish (a job that is
 * killed instead is reclaimed by another worker after its lock times out).
 */
export async function startWorker(opts: WorkerOptions) {
  let running = true;
  const sleepers = new Set<() => void>();
  const wakeAll = () => {
    for (const wake of sleepers) wake();
    sleepers.clear();
  };
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        sleepers.delete(done);
        resolve();
      }, ms);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      sleepers.add(done);
    });

  let listener: pg.Client | undefined;
  if (opts.listenClient) {
    try {
      listener = opts.listenClient();
      await listener.connect();
      listener.on('notification', wakeAll);
      listener.on('error', (error) => opts.log('worker.listen_error', { error: error.message }));
      await listener.query('listen lumen_jobs');
    } catch (error) {
      opts.log('worker.listen_unavailable', { error: error instanceof Error ? error.message : String(error) });
      listener = undefined;
    }
  }

  const loop = async (slot: number) => {
    const workerId = `${opts.workerId}#${slot}`;
    let failures = 0;
    while (running) {
      try {
        const result = await runNextJob(opts.ctx, { workerId, handlers: opts.handlers, log: opts.log });
        failures = 0;
        if (result.status === 'idle') await sleep(opts.pollMs);
      } catch (error) {
        // Database unavailable or similar: back off, keep the process alive.
        failures++;
        opts.log('worker.loop_error', { slot, error: error instanceof Error ? error.message : String(error) });
        await sleep(Math.min(60_000, 1_000 * 2 ** failures));
      }
    }
  };

  opts.log('worker.started', { concurrency: opts.concurrency, kinds: Object.keys(opts.handlers) });
  const loops = Array.from({ length: opts.concurrency }, (_, i) => loop(i));

  return {
    /** Wakes idle loops (used by tests and by NOTIFY). */
    wake: wakeAll,
    async stop() {
      running = false;
      wakeAll();
      await Promise.all(loops);
      await listener?.end().catch(() => {});
    },
  };
}
