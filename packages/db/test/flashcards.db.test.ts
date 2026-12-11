import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, curriculum, flashcards, jobs, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let pathId: string;
let lessonId: string;

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  pathId = await asSystem(db, (tx) =>
    curriculum.insertPath(tx, {
      ownerId: alice,
      subjectId: null,
      goalId: null,
      title: 'Statistics basics',
      description: null,
      levelFrom: 0,
      levelTo: 2,
      estimatedMinutes: 20,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        {
          title: 'Describing data',
          summary: null,
          milestone: false,
          lessons: [{ title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [] }] }],
        },
      ],
    }),
  );
  lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
});
afterAll(() => db.destroy());

const basic = (userId: string, front = 'What is the mean?') => ({ userId, lessonId, pathId, type: 'basic' as const, front, back: 'The average' });

describe('flashcards', () => {
  it('lets a learner write, edit, suspend and delete their own cards, each with a new schedule', async () => {
    const card = await asUser(db, alice, (tx) => flashcards.createCard(tx, basic(alice)));
    expect(card.origin).toBe('manual');
    const withSchedule = await asUser(db, alice, (tx) => flashcards.getCard(tx, alice, card.id));
    expect(withSchedule).toMatchObject({ state: 0, reps: 0, version: 0 });

    await asUser(db, alice, (tx) => flashcards.createCard(tx, { ...basic(alice), type: 'cloze', front: 'The {{median}} is the middle value.', back: '' }));
    expect(await asUser(db, alice, (tx) => flashcards.listCards(tx, alice, { lessonId }))).toHaveLength(2);
    expect(await asUser(db, alice, (tx) => flashcards.countForLesson(tx, alice, lessonId))).toEqual({ cards: 2, aiSets: 0 });

    expect(await asUser(db, alice, (tx) => flashcards.updateCard(tx, alice, card.id, { front: 'Define the mean', suspended: true }))).toMatchObject({ front: 'Define the mean', suspended: true });
    const decks = await asUser(db, alice, (tx) => flashcards.deckCounts(tx, alice, new Date()));
    expect(decks).toEqual([expect.objectContaining({ pathId, total: 2, newCards: 1, suspended: 1, due: 0 })]);

    expect(await asUser(db, alice, (tx) => flashcards.deleteCard(tx, alice, card.id))).not.toBeNull();
    expect(await asSystem(db, (tx) => tx.selectFrom('card_schedules').select('card_id').where('card_id', '=', card.id).execute())).toEqual([]);
  });

  it('keeps cards private and schedules, reviews and AI origin server-only', async () => {
    const card = await asUser(db, alice, (tx) => flashcards.createCard(tx, basic(alice, 'Private?')));
    expect(await asUser(db, bob, (tx) => flashcards.getCard(tx, alice, card.id))).toBeUndefined();
    expect(await asUser(db, bob, (tx) => flashcards.updateCard(tx, alice, card.id, { front: 'Hacked' }))).toBeUndefined();
    expect(await asUser(db, bob, (tx) => flashcards.deleteCard(tx, alice, card.id))).toBeNull();
    expect(await asUser(db, bob, (tx) => tx.selectFrom('card_schedules').select('card_id').where('card_id', '=', card.id).execute())).toEqual([]);
    // Bob can't write cards on Alice's lesson, nor in Alice's name.
    await expect(asUser(db, bob, (tx) => flashcards.createCard(tx, basic(bob)))).rejects.toThrow(/row-level security/);
    await expect(asUser(db, bob, (tx) => flashcards.createCard(tx, basic(alice)))).rejects.toThrow(/row-level security/);
    // A learner can't claim AI origin, change the type, move a schedule or log a review.
    await expect(asUser(db, alice, (tx) => tx.insertInto('flashcards').values({ ...rowOf(alice), origin: 'ai' }).execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('flashcards').set({ type: 'cloze' }).where('id', '=', card.id).execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('card_schedules').set({ due_at: new Date('2099-01-01') }).where('card_id', '=', card.id).execute())).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, alice, (tx) =>
        flashcards.insertReview(tx, {
          userId: alice,
          cardId: card.id,
          pathId,
          rating: 3,
          stateBefore: 0,
          dueBefore: new Date(),
          stabilityAfter: 1,
          difficultyAfter: 5,
          elapsedDays: 0,
          scheduledDays: 0,
          durationMs: null,
          reviewedAt: new Date(),
        }),
      ),
    ).rejects.toThrow(/permission denied/);
    // Bad cards are refused by the database too.
    await expect(asUser(db, alice, (tx) => flashcards.createCard(tx, { ...basic(alice), back: '  ' }))).rejects.toThrow(/check constraint/);
    await expect(asUser(db, alice, (tx) => flashcards.createCard(tx, { ...basic(alice), type: 'cloze', front: 'No hidden part', back: '' }))).rejects.toThrow(/check constraint/);
  });

  it('saves AI cards with their concepts and guards schedule updates with a version', async () => {
    const concept = await db.insertInto('concepts').values({ slug: `fc-${Date.now()}`, name: 'Mean', subject_id: null }).returning('id').executeTakeFirstOrThrow();
    const job = await asSystem(db, (tx) => jobs.enqueueJob(tx, { userId: alice, kind: 'flashcards.generate', payload: {}, idempotencyKey: `fc:${lessonId}`, targetId: lessonId }));
    await asSystem(db, (tx) => tx.updateTable('generation_jobs').set({ status: 'succeeded', finished_at: new Date() }).where('id', '=', job.id).execute());
    const [id] = await asSystem(db, (tx) =>
      flashcards.insertAiCards(tx, { userId: alice, lessonId, pathId, jobId: job.id, cards: [{ type: 'basic', front: 'AI question', back: 'AI answer', conceptIds: [concept.id, concept.id] }] }),
    );
    expect(await asUser(db, alice, (tx) => flashcards.cardConceptIds(tx, id!))).toEqual([concept.id]);
    expect((await asUser(db, alice, (tx) => flashcards.countForLesson(tx, alice, lessonId))).aiSets).toBe(1);

    const now = new Date();
    const next = { state: 1, dueAt: new Date(now.getTime() + 600_000), stability: 2.3, difficulty: 5.1, elapsedDays: 0, scheduledDays: 0, learningSteps: 1, reps: 1, lapses: 0, lastReviewAt: now };
    expect(await asSystem(db, (tx) => flashcards.updateSchedule(tx, id!, 0, next))).toEqual({ version: 1 });
    // A second writer holding the old version loses.
    expect(await asSystem(db, (tx) => flashcards.updateSchedule(tx, id!, 0, next))).toBeNull();
    expect(await asUser(db, alice, (tx) => flashcards.dueCards(tx, alice, { now: new Date(now.getTime() + 601_000), limit: 10 }))).toEqual([expect.objectContaining({ id, state: 1 })]);
  });
});

const rowOf = (userId: string) => ({ user_id: userId, lesson_id: lessonId, path_id: pathId, type: 'basic' as const, front: 'Q', back: 'A' });
