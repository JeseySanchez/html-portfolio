import { randomUUID } from 'node:crypto';
import type { AiObserver, StructuredRequest, TextModel } from '@lumen/ai';
import { asSystem, createDb, curriculum, jobs, lessons, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { z } from 'zod';
import { flashcardsService, ServiceError, type ServiceContext } from '../src';
import type { FlashcardDraft } from '../src/domain';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

let db: Db;
let clock = new Date('2026-12-17T09:00:00Z');
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

/** Test-only structured TextModel double (D-014): returns scripted outputs in order. */
function scripted(outputs: FlashcardDraft[]) {
  const prompts: string[] = [];
  const factory = (observer: AiObserver): TextModel => ({
    provider: 'test',
    async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>) {
      const next = outputs.shift();
      if (!next) throw new Error('scripted model ran out of outputs');
      prompts.push(req.payload.messages.at(-1)!.content);
      const record = {
        feature: req.feature,
        provider: 'test',
        model: 'claude-opus-5-5',
        promptId: req.promptId,
        promptVersion: req.promptVersion,
        usage: { inputTokens: 2000, outputTokens: 800, cacheReadTokens: 0, cacheWriteTokens: 0 },
        costUsd: 0.02,
        latencyMs: 5,
        stopReason: 'end_turn',
        status: 'ok' as const,
        errorCode: null,
      };
      await observer(record);
      return { data: next as z.infer<S>, record };
    },
    async *streamText() {
      throw new Error('not used');
    },
  });
  return { factory, prompts };
}

const ctx = (createTextModel: ServiceContext['createTextModel'] = null): ServiceContext => ({ db, createTextModel, now: () => clock });
// Only flashcard jobs: other test files share the database.
const runOnce = (c: ServiceContext) => runNextJob(c, { workerId: `test-${randomUUID()}`, handlers: { 'flashcards.generate': JOB_HANDLERS['flashcards.generate']! }, retryBaseMs: 10 });

async function startedPath(owner: string) {
  const slug = `fc-mean-${randomUUID().slice(0, 8)}`;
  const { id: conceptId } = await db.insertInto('concepts').values({ slug, name: 'Mean', subject_id: null }).returning('id').executeTakeFirstOrThrow();
  const pathId = await asSystem(db, async (tx) => {
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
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
          lessons: [{ title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [conceptId] }] }],
        },
      ],
    });
    await curriculum.setPathStatus(tx, id, 'active', clock);
    await curriculum.enroll(tx, owner, id, null);
    return id;
  });
  const lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
  await asSystem(db, async (tx) => {
    const job = await jobs.enqueueJob(tx, { userId: owner, kind: 'lesson.generate', payload: {}, idempotencyKey: `k:${lessonId}`, targetId: lessonId });
    const v = await lessons.startVersion(tx, { lessonId, pathId, jobId: job.id, adjustment: null, promptId: 'lesson', promptVersion: 1 });
    await lessons.finishVersion(tx, v, '## The mean\n\nAdd every value and divide by how many there are.', 'm');
    await tx.updateTable('generation_jobs').set({ status: 'succeeded', finished_at: new Date() }).where('id', '=', job.id).execute();
  });
  return { pathId, lessonId, conceptId, slug };
}

const card = (front: string, slug: string, type: 'basic' | 'cloze' = 'basic', back = 'An answer') => ({ type, front, back, concept_keys: [slug] });

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('flashcards service', () => {
  it('writes a set of AI cards from the lesson, tagged with its concepts', async () => {
    const me = await newUser();
    const { lessonId, conceptId, slug } = await startedPath(me);
    const model = scripted([
      {
        cards: [
          card('What is the mean?', slug),
          card('How do you compute the mean?', slug),
          card('The {{mean}} adds every value and divides by the count.', slug, 'cloze', ''),
          card('Broken cloze', slug, 'cloze', ''),
          card('Why divide by the count?', slug),
          card('What does the mean summarise?', slug),
        ],
      },
    ]);
    const c = ctx(model.factory);
    const first = await flashcardsService.requestFlashcards(c, me, lessonId);
    expect(first.created).toBe(true);
    expect(await flashcardsService.requestFlashcards(c, me, lessonId)).toEqual({ jobId: first.jobId, created: false });
    expect((await flashcardsService.getLessonCards(c, me, lessonId)).job?.status).toBe('queued');

    await runOnce(c);
    const view = await flashcardsService.getLessonCards(c, me, lessonId);
    expect(view.job).toBeNull();
    expect(view.cards).toHaveLength(5); // the broken cloze was dropped
    expect(view.cards.every((k) => k.origin === 'ai' && k.state === 'new')).toBe(true);
    expect(model.prompts[0]).toContain('Add every value and divide');
    const links = await db.selectFrom('flashcard_concepts').select('concept_id').where('card_id', 'in', view.cards.map((k) => k.id)).execute();
    expect(new Set(links.map((l) => l.concept_id))).toEqual(new Set([conceptId]));
  });

  it('reviews cards on the FSRS schedule and turns AI-card reviews into evidence', async () => {
    const me = await newUser();
    const { lessonId, pathId, conceptId, slug } = await startedPath(me);
    const model = scripted([{ cards: [card('What is the mean?', slug), card('Why divide by n?', slug), card('What does the mean summarise?', slug), card('Is the mean robust?', slug)] }]);
    const c = ctx(model.factory);
    await flashcardsService.requestFlashcards(c, me, lessonId);
    await runOnce(c);
    const manual = await flashcardsService.createCard(c, me, lessonId, { type: 'cloze', front: 'The {{median}} is the middle value.' });

    const session = await flashcardsService.getReviewSession(c, me, { pathId });
    expect(session.cards).toHaveLength(5);
    expect(session.remaining).toEqual({ due: 0, newCards: 5 });
    const ai = session.cards[0]!;
    expect(ai.intervals).toMatchObject({ 1: '1 min', 3: '10 min' });

    // Good on a new card: a learning step, so it comes back in this session.
    const r1 = await flashcardsService.reviewCard(c, me, { cardId: ai.id, rating: 3, version: ai.version, durationMs: 4200 });
    expect(r1.state).toBe('learning');
    expect(r1.requeue).toMatchObject({ id: ai.id, version: ai.version + 1 });
    // A stale version (e.g. a second tab) is refused.
    await expect(flashcardsService.reviewCard(c, me, { cardId: ai.id, rating: 3, version: ai.version })).rejects.toMatchObject({ code: 'conflict' });

    later(10);
    const r2 = await flashcardsService.reviewCard(c, me, { cardId: ai.id, rating: 3, version: r1.requeue!.version });
    expect(r2.state).toBe('review');
    expect(r2.requeue).toBeNull();
    expect(r2.dueAt.getTime() - clock.getTime()).toBeGreaterThanOrEqual(86_400_000);

    // Each review of an AI card is retrieval evidence; the repeat within a day counts for a quarter.
    const evidence = await db.selectFrom('mastery_evidence').select(['evidence_type', 'outcome', 'weight']).where('user_id', '=', me).where('concept_id', '=', conceptId).orderBy('occurred_at').execute();
    expect(evidence.map((e) => [e.evidence_type, Number(e.outcome), Number(e.weight)])).toEqual([
      ['retrieval', 1, 0.6],
      ['retrieval', 1, 0.15],
    ]);
    const state = await db.selectFrom('learner_concept_states').selectAll().where('user_id', '=', me).where('concept_id', '=', conceptId).executeTakeFirstOrThrow();
    expect(state.state).toBe('practicing');

    // A manual card has no concepts: its reviews never move the learner model.
    const manualView = session.cards.find((k) => k.id === manual.id)!;
    await flashcardsService.reviewCard(c, me, { cardId: manual.id, rating: 1, version: manualView.version });
    expect(await db.selectFrom('mastery_evidence').select('id').where('user_id', '=', me).execute()).toHaveLength(2);

    // Three reviews logged; the graduated card is no longer due.
    expect(await db.selectFrom('card_reviews').select('rating').where('user_id', '=', me).execute()).toHaveLength(3);
    const after = await flashcardsService.getReviewSession(c, me, { pathId });
    expect(after.cards.map((k) => k.id)).not.toContain(ai.id);
    expect(after.nextDue).not.toBeNull();
  });

  it('limits new cards per day, skips suspended cards and keeps cards private', async () => {
    const me = await newUser();
    const other = await newUser();
    const { lessonId, pathId } = await startedPath(me);
    const c = ctx();
    const made = [];
    for (let i = 0; i < 22; i++) made.push(await flashcardsService.createCard(c, me, lessonId, { front: `Question ${i}?`, back: `Answer ${i}` }));
    await flashcardsService.updateCard(c, me, made[0]!.id, { suspended: true });

    const decks = await flashcardsService.getDecks(c, me);
    expect(decks.decks).toEqual([expect.objectContaining({ pathId, total: 22, newCards: 21, suspended: 1 })]);
    expect(decks.totals.newAvailable).toBe(20);

    const session = await flashcardsService.getReviewSession(c, me);
    expect(session.cards).toHaveLength(20);
    expect(session.cards.map((k) => k.id)).not.toContain(made[0]!.id);
    for (const k of session.cards) await flashcardsService.reviewCard(c, me, { cardId: k.id, rating: 4, version: k.version });
    // Easy on a new card skips learning; the day's allowance is used up.
    const next = await flashcardsService.getReviewSession(c, me);
    expect(next.cards).toEqual([]);
    expect(next.newAllowance).toBe(0);
    await expect(flashcardsService.reviewCard(c, me, { cardId: made[0]!.id, rating: 3, version: 0 })).rejects.toMatchObject({ code: 'conflict' });

    // Validation, editing and privacy.
    await expect(flashcardsService.createCard(c, me, lessonId, { type: 'cloze', front: 'No braces' })).rejects.toBeInstanceOf(ServiceError);
    expect(await flashcardsService.updateCard(c, me, made[1]!.id, { type: 'basic', front: 'Edited?', back: 'Yes' })).toMatchObject({ front: 'Edited?' });
    await expect(flashcardsService.updateCard(c, other, made[1]!.id, { suspended: true })).rejects.toMatchObject({ code: 'not_found' });
    await expect(flashcardsService.reviewCard(c, other, { cardId: made[1]!.id, rating: 3, version: 1 })).rejects.toMatchObject({ code: 'not_found' });
    await expect(flashcardsService.getDeck(c, other, pathId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(flashcardsService.createCard(c, other, lessonId, { front: 'Mine?', back: 'No' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await flashcardsService.getDeck(c, me, pathId)).cards).toHaveLength(22);
    await flashcardsService.deleteCard(c, me, made[2]!.id);
    expect((await flashcardsService.getDeck(c, me, pathId)).counts.total).toBe(21);
  });
});
