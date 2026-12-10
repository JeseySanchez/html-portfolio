import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, learner, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let conceptId: string;

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  conceptId = (await db.insertInto('concepts').values({ slug: `c-${randomUUID().slice(0, 8)}`, name: 'Median' }).returning('id').executeTakeFirstOrThrow()).id;
});
afterAll(() => db.destroy());

const item = (sourceId: string, outcome = 1) => ({
  userId: alice,
  conceptId,
  type: 'assessment' as const,
  outcome,
  weight: 1,
  sourceType: 'response' as const,
  sourceId,
  pathId: null,
  occurredAt: new Date(),
});

describe('learner model tables', () => {
  it('records each source once, and keeps estimates private and read-only', async () => {
    const source = randomUUID();
    await asSystem(db, (tx) => learner.insertEvidence(tx, [item(source), item(source, 0)]));
    await asSystem(db, (tx) => learner.insertEvidence(tx, [item(source, 0)]));
    expect(await asUser(db, alice, (tx) => learner.listEvidence(tx, alice, [conceptId]))).toMatchObject([{ outcome: 1 }]);

    const now = new Date();
    await asSystem(db, (tx) =>
      learner.upsertState(tx, { userId: alice, conceptId, mastery: 0.6, confidence: 0.5, state: 'practicing', evidenceCount: 1, evidenceTypes: 2, firstEvidenceAt: now, lastEvidenceAt: now, explain: { summary: 'x' } }),
    );
    expect(await asUser(db, alice, (tx) => learner.getStates(tx, alice))).toMatchObject([{ concept_id: conceptId, mastery: 0.6, explain: { summary: 'x' } }]);
    expect(await asUser(db, bob, (tx) => learner.getStates(tx, alice))).toEqual([]);
    expect(await asUser(db, bob, (tx) => learner.listEvidence(tx, alice, [conceptId]))).toEqual([]);

    // A learner can't write evidence or set their own mastery.
    await expect(asUser(db, alice, (tx) => learner.insertEvidence(tx, [item(randomUUID())]))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('learner_concept_states').set({ mastery: 1, state: 'mastered' }).where('user_id', '=', alice).execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.deleteFrom('mastery_evidence').where('user_id', '=', alice).execute())).rejects.toThrow(/permission denied/);
  });
});
