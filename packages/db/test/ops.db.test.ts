import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ops, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let user: string;
beforeAll(async () => {
  db = testDb();
  user = await createUser(db);
});
afterAll(() => db.destroy());

describe('consume_rate_limit', () => {
  it('allows up to capacity, then blocks until refilled', async () => {
    const params = { userId: user, action: 'tutor', capacity: 3, refillPerSecond: 0 };
    expect(await ops.consumeRateLimit(db, params)).toBe(true);
    expect(await ops.consumeRateLimit(db, params)).toBe(true);
    expect(await ops.consumeRateLimit(db, params)).toBe(true);
    expect(await ops.consumeRateLimit(db, params)).toBe(false);
  });

  it('refills over time', async () => {
    const params = { userId: user, action: 'fast', capacity: 1, refillPerSecond: 50 };
    expect(await ops.consumeRateLimit(db, params)).toBe(true);
    expect(await ops.consumeRateLimit(db, params)).toBe(false);
    await new Promise((r) => setTimeout(r, 60));
    expect(await ops.consumeRateLimit(db, params)).toBe(true);
  });

  it('is safe under concurrent calls (never over-admits)', async () => {
    const params = { userId: user, action: 'burst', capacity: 5, refillPerSecond: 0 };
    const results = await Promise.all(Array.from({ length: 12 }, () => ops.consumeRateLimit(db, params)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });
});

describe('usage quotas', () => {
  it('accumulates spend per period', async () => {
    await ops.addQuotaUsage(db, user, '2026-12-01', 0.25, 5);
    const row = await ops.addQuotaUsage(db, user, '2026-12-01', 0.5, 5);
    expect(row.credits_used).toBeCloseTo(0.75);
    expect(row.credits_limit).toBe(5);
  });
});
