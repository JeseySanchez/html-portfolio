import { randomUUID } from 'node:crypto';
import type { AiObserver, StructuredRequest, TextModel } from '@lumen/ai';
import { asUser, createDb, userExport, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { z } from 'zod';
import { assessmentsService, flashcardsService, MemoryBlobStore, researchService, ServiceError, sourcePracticeService, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

/**
 * A stand-in for Claude that reads the numbered passages it was sent and writes cards or questions
 * quoting them. `wrong` items quote text that is not in the passage they name (they must be dropped).
 */
type Passage = { n: number; text: string };
const requests: StructuredRequest<z.ZodType>[] = [];

function passagesOf(req: StructuredRequest<z.ZodType>): Passage[] {
  const out: Passage[] = [];
  const re = /=== Passage (\d+) \([^)]*\) ===\n([\s\S]*?)(?=\n\n=== Passage |\n<\/sources>)/g;
  for (const m of req.payload.context!.matchAll(re)) out.push({ n: Number(m[1]), text: m[2]! });
  return out;
}
/** A verbatim piece of the passage; `k` picks a different place in it. */
const quoteOf = (p: Passage, k = 0) => {
  const start = (k * 97) % Math.max(1, p.text.length - 80);
  return p.text.slice(start, start + 70).trim();
};

function cardsFor(req: StructuredRequest<z.ZodType>) {
  const ps = passagesOf(req);
  const cards = Array.from({ length: 10 }, (_, i) => {
    const p = ps[i % ps.length]!;
    return { type: 'basic', front: `Question ${i + 1} about passage ${p.n}?`, back: `Answer ${i + 1}.`, passage: p.n, quote: quoteOf(p, i) };
  });
  cards.push({ type: 'basic', front: 'A card about something the sources never said?', back: 'Nothing.', passage: 1, quote: 'Mitochondria are the powerhouse of the cell.' });
  cards.push({ ...cards[0]!, front: cards[0]!.front.toUpperCase() });
  return { cards };
}

function quizFor(req: StructuredRequest<z.ZodType>, wrongFirst: boolean) {
  const ps = passagesOf(req);
  const questions = Array.from({ length: 10 }, (_, i) => {
    const p = ps[i % ps.length]!;
    const base = { stem: `Which statement about passage ${p.n} is right (${i + 1})?`, options: [], correct_option: 0, correct_boolean: false, accepted_answers: [], model_answer: '', criteria: [], explanation: 'The passage says so directly.', difficulty: 2, passage: p.n, quote: quoteOf(p, i) };
    if (i === 9) return { ...base, type: 'short_answer', stem: `Explain the point of passage ${p.n}.`, model_answer: 'A clear answer in one sentence.', criteria: ['Names the main idea', 'Gives the reason'] };
    return { ...base, type: 'mcq', options: [`Right ${i}`, `Wrong A ${i}`, `Wrong B ${i}`, `Wrong C ${i}`] };
  });
  if (wrongFirst) questions[2] = { ...questions[2]!, quote: 'A sentence that is in none of the sources at all.' };
  return { title: 'Check your understanding: Reading list', questions };
}

const factory = (observer: AiObserver): TextModel => ({
  provider: 'test',
  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>) {
    requests.push(req as unknown as StructuredRequest<z.ZodType>);
    const isRepair = req.payload.messages.length > 1;
    const data = req.promptId === 'source_cards' ? cardsFor(req as unknown as StructuredRequest<z.ZodType>) : quizFor(req as unknown as StructuredRequest<z.ZodType>, !isRepair);
    const record = {
      feature: req.feature,
      provider: 'test',
      model: 'claude-opus-5-5',
      promptId: req.promptId,
      promptVersion: req.promptVersion,
      usage: { inputTokens: 20000, outputTokens: 2000, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: 0.1,
      latencyMs: 5,
      stopReason: 'end_turn',
      status: 'ok' as const,
      errorCode: null,
    };
    await observer(record);
    return { data: data as z.infer<S>, record };
  },
  async *streamText() {
    throw new Error('not used');
  },
});

let db: Db;
let clock = new Date('2026-12-24T09:00:00Z');
const blobs = new MemoryBlobStore();
const ctx = (over: Partial<ServiceContext> = {}): ServiceContext => ({ db, createTextModel: factory, now: () => clock, blobs, embedder: null, ...over });

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

async function drain(kind: string) {
  const handlers = { [kind]: JOB_HANDLERS[kind]! };
  for (let i = 0; i < 20; i++) if ((await runNextJob(ctx(), { workerId: `t-${randomUUID()}`, handlers, retryBaseMs: 1 })).status === 'idle') return;
}

const OSMOSIS = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. Osmosis moves water across a membrane toward the side with more solute. A cell in pure water swells, while a cell in salty water shrinks.`).join('\n\n');
const PRINTING = 'The printing press spread books across Europe quickly. Literacy rose in the following century.\n\n'.repeat(3);

async function notebook(userId: string) {
  const { id } = await researchService.createNotebook(ctx(), userId, { title: 'Reading list' });
  await researchService.addPastedText(ctx(), userId, id, { title: 'Osmosis notes', text: OSMOSIS });
  await researchService.addPastedText(ctx(), userId, id, { title: 'Printing history', text: PRINTING });
  await drain('source.ingest');
  return id;
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('cards from sources', () => {
  it('writes grounded cards that open at their passage, join the review queue and leave the learner model alone', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    let panel = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    expect(panel).toMatchObject({ available: true, cards: [], quizzes: [], canMakeCards: true, canMakeQuiz: true, jobs: { cards: null, quiz: null } });

    const first = await sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'cards', sourceIds: panel.defaultSourceIds, focus: ' osmosis ' });
    // Asking again while the set is being written returns the same job.
    expect(await sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'cards', sourceIds: panel.defaultSourceIds })).toEqual({ jobId: first.jobId, created: false });
    expect((await sourcePracticeService.getPracticePanel(ctx(), user, notebookId)).jobs.cards).toMatchObject({ id: first.jobId, status: 'queued' });
    await drain('source_cards.generate');

    // The sources went as one cached context block of numbered passages; the focus as untrusted text.
    const req = requests.at(-1)!;
    expect(req.payload.context).toContain('=== Passage 1 (Osmosis notes) ===');
    expect(req.payload.context).toContain('(Printing history)');
    expect(req.payload.messages[0]!.content).toContain('<focus>\nosmosis\n</focus>');

    panel = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    expect(panel.jobs.cards, JSON.stringify(panel.jobs.cards)).toBeNull();
    // 10 grounded cards; the made-up quote and the repeated card were dropped.
    expect(panel.cards).toHaveLength(10);
    expect(panel.cardCounts).toMatchObject({ total: 10, newCards: 10, due: 0 });
    for (const c of panel.cards) {
      expect(c.passage).not.toBeNull();
      const text = await db.selectFrom('source_texts').select('text').where('source_id', '=', c.passage!.sourceId!).executeTakeFirstOrThrow();
      expect(text.text.slice(c.passage!.at, c.passage!.at + c.passage!.len)).toBe(c.passage!.quote);
    }

    // The flashcards page and the review queue include them.
    const decks = await flashcardsService.getDecks(ctx(), user);
    expect(decks.notebookDecks).toEqual([expect.objectContaining({ notebookId, notebookTitle: 'Reading list', total: 10, newCards: 10 })]);
    expect(decks.totals).toMatchObject({ cards: 10, newAvailable: 10 });
    const all = await flashcardsService.getReviewSession(ctx(), user);
    const scoped = await flashcardsService.getReviewSession(ctx(), user, { notebookId });
    expect(scoped.notebook).toEqual({ id: notebookId, title: 'Reading list' });
    expect(scoped.cards.map((c) => c.id)).toEqual(all.cards.map((c) => c.id));
    // Cards within one set come in id order, so pick one by its source.
    const card = scoped.cards.find((c) => c.passage?.sourceTitle === 'Osmosis notes')!;
    expect(card).toMatchObject({ notebookId, notebookTitle: 'Reading list', lessonId: null, pathId: null });

    // Reviewing schedules the card and logs a review without a path, and writes no learner evidence.
    const reviewed = await flashcardsService.reviewCard(ctx(), user, { cardId: card.id, rating: 3, version: card.version, durationMs: 4000 });
    expect(reviewed.state).not.toBe('new');
    const log = await db.selectFrom('card_reviews').select(['path_id', 'rating']).where('card_id', '=', card.id).execute();
    expect(log).toEqual([{ path_id: null, rating: 3 }]);
    expect(await db.selectFrom('mastery_evidence').select('id').where('user_id', '=', user).execute()).toEqual([]);

    // Learners can edit and suspend them like any card.
    await flashcardsService.updateCard(ctx(), user, card.id, { front: 'Edited front?', back: 'Edited back.' });
    const edited = await flashcardsService.updateCard(ctx(), user, card.id, { suspended: true });
    expect(edited).toMatchObject({ notebook_id: notebookId, suspended: true });

    // Removing a source keeps its cards and their quotes, without the link.
    const sourceId = card.passage!.sourceId!;
    await researchService.removeSource(ctx(), user, sourceId);
    panel = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    const orphaned = panel.cards.filter((c) => c.passage!.sourceTitle === 'Osmosis notes');
    expect(orphaned.length).toBeGreaterThan(0);
    expect(orphaned.every((c) => c.passage!.sourceId === null && c.passage!.quote.length > 0)).toBe(true);

    // The export carries them; deleting the notebook deletes them.
    const exported = await userExport.collectUserData(db, user);
    expect((exported.flashcards as { notebook_id: string | null; quote: string | null }[]).every((c) => c.notebook_id === notebookId && c.quote)).toBe(true);
    await researchService.deleteNotebook(ctx(), user, notebookId);
    expect(await db.selectFrom('flashcards').select('id').where('user_id', '=', user).execute()).toEqual([]);
  });

  it('checks the request', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const other = await newUser();
    await expect(sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'cards', sourceIds: [] })).rejects.toMatchObject({ code: 'validation' });
    await expect(sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'poster', sourceIds: [randomUUID()] })).rejects.toMatchObject({ code: 'validation' });
    await expect(sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'quiz', sourceIds: [randomUUID()] })).rejects.toMatchObject({ code: 'validation' });
    await expect(sourcePracticeService.getPracticePanel(ctx(), other, notebookId)).rejects.toBeInstanceOf(ServiceError);
    await expect(sourcePracticeService.requestPractice(ctx(), other, notebookId, { kind: 'quiz', sourceIds: [randomUUID()] })).rejects.toMatchObject({ code: 'not_found' });
    const { sources } = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    await expect(sourcePracticeService.requestPractice(ctx({ createTextModel: null }), user, notebookId, { kind: 'quiz', sourceIds: [sources[0]!.id] })).rejects.toMatchObject({ code: 'ai_unavailable' });
  });
});

describe('quizzes from sources', () => {
  it('repairs ungrounded questions, then shows each question’s passage only after it is answered', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const { sources } = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    const before = requests.length;
    await sourcePracticeService.requestPractice(ctx(), user, notebookId, { kind: 'quiz', sourceIds: [sources[0]!.id] });
    await drain('source_quiz.generate');

    // One repair round, told which quote was wrong.
    expect(requests.length - before).toBe(2);
    expect(requests.at(-1)!.payload.messages.at(-1)!.content).toContain('Question 3: its quote is not in passage');

    const panel = await sourcePracticeService.getPracticePanel(ctx(), user, notebookId);
    expect(panel.quizzes).toEqual([expect.objectContaining({ title: 'Check your understanding: Reading list', questionCount: 10, attempts: 0, bestScore: null })]);
    const quizId = panel.quizzes[0]!.id;

    // Passages are hidden from the learner's own reads (no column grant), like the answer key.
    await expect(asUser(db, user, (tx) => tx.selectFrom('questions').select('quote').where('assessment_id', '=', quizId).execute())).rejects.toThrow(/permission denied/);

    let view = await assessmentsService.getAssessment(ctx(), user, quizId);
    expect(view).toMatchObject({ assessment: { kind: 'source_quiz' }, path: null, module: null, lesson: null, notebook: { id: notebookId, title: 'Reading list' } });
    const { attemptId } = await assessmentsService.startAttempt(ctx(), user, quizId);
    const q1 = view.questions[0]!;
    await assessmentsService.answerQuestion(ctx(), user, { attemptId, questionId: q1.id, choice: '0' });
    view = await assessmentsService.getAssessment(ctx(), user, quizId);
    const answer = view.answers[q1.id]!;
    expect(answer.passage).toMatchObject({ sourceId: sources[0]!.id, sourceTitle: 'Osmosis notes' });
    const text = await db.selectFrom('source_texts').select('text').where('source_id', '=', sources[0]!.id).executeTakeFirstOrThrow();
    expect(text.text.slice(answer.passage!.at, answer.passage!.at + answer.passage!.len)).toBe(answer.passage!.quote);
    // Unanswered questions reveal nothing yet.
    expect(Object.keys(view.answers)).toEqual([q1.id]);
    // Source quizzes practise no course concepts.
    expect(await db.selectFrom('mastery_evidence').select('id').where('user_id', '=', user).execute()).toEqual([]);

    // The export carries the notebook and the passages.
    const exported = await userExport.collectUserData(db, user);
    const a = (exported.assessments as { notebook_id: string | null; questions: { quote: string | null }[] }[])[0]!;
    expect(a.notebook_id).toBe(notebookId);
    expect(a.questions.every((q) => q.quote)).toBe(true);

    clock = new Date(clock.getTime() + 60_000);
    await researchService.deleteNotebook(ctx(), user, notebookId);
    expect(await db.selectFrom('assessments').select('id').where('owner_id', '=', user).execute()).toEqual([]);
  });
});
