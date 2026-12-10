import { randomUUID } from 'node:crypto';
import type { ServiceContext } from '@lumen/core';
import { createDb, jobs, type Db } from '@lumen/db';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { startWorker } from '../src/worker';

let db: Db;
beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 6 });
});
afterAll(() => db.destroy());

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('worker process', () => {
  it('wakes on NOTIFY, runs the job and stops gracefully', async () => {
    const ctx: ServiceContext = { db, createTextModel: null, now: () => new Date() };
    const seen: string[] = [];
    const worker = await startWorker({
      ctx,
      workerId: `test-${randomUUID()}`,
      concurrency: 2,
      // Polling alone would take a minute; finishing in seconds proves LISTEN/NOTIFY works.
      pollMs: 60_000,
      listenClient: () => new pg.Client({ connectionString: inject('databaseUrl') }),
      handlers: {
        'test.worker': async ({ job, progress }) => {
          await progress(50, 'halfway');
          seen.push((job.payload as { n: number }).n.toString());
          return { done: true };
        },
      },
      log: () => {},
    });
    // Let both loops go idle first.
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    const { id } = await jobs.enqueueJob(db, { userId: null, kind: 'test.worker', payload: { n: 7 } });
    const finished = await waitFor(async () => {
      const row = await db.selectFrom('generation_jobs').select(['status', 'result_ref']).where('id', '=', id).executeTakeFirst();
      return row?.status === 'succeeded' ? row : undefined;
    }, 10_000);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(finished.result_ref).toEqual({ done: true });
    expect(seen).toEqual(['7']);
    await worker.stop();
  });

  it('records a failure with a safe message when a handler throws', async () => {
    const ctx: ServiceContext = { db, createTextModel: null, now: () => new Date() };
    const worker = await startWorker({
      ctx,
      workerId: `test-${randomUUID()}`,
      concurrency: 1,
      pollMs: 100,
      handlers: {
        'test.broken': async () => {
          throw new TypeError('secret internal detail');
        },
      },
      log: () => {},
    });
    const { id } = await jobs.enqueueJob(db, { userId: null, kind: 'test.broken', payload: {}, maxAttempts: 1 });
    const row = await waitFor(async () => {
      const r = await db.selectFrom('generation_jobs').select(['status', 'error_message', 'last_error']).where('id', '=', id).executeTakeFirst();
      return r?.status === 'failed' ? r : undefined;
    }, 10_000);
    expect(row.error_message).not.toMatch(/secret/);
    expect(row.last_error).toMatch(/secret internal detail/);
    await worker.stop();
  });
});
