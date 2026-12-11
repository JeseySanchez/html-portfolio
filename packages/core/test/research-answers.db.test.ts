import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type CitedStreamEvent, type CitedStreamRequest, type TextModel } from '@lumen/ai';
import { asSystem, createDb, ops, userExport, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MemoryBlobStore, researchAnswerService, researchService, type ResearchStreamEvent, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

/**
 * A stand-in for Claude: it answers in two blocks, citing the first block of the first two passages
 * it was sent, plus one citation with altered text (which must be dropped).
 */
class FakeCitedModel implements TextModel {
  readonly provider = 'fake';
  static last: CitedStreamRequest | null = null;
  constructor(
    private readonly observer: AiObserver,
    private readonly behaviour: 'cite' | 'fail' | 'abort' = 'cite',
  ) {}
  generateStructured(): never {
    throw new Error('not used');
  }
  async *streamText(): AsyncIterable<string> {
    throw new Error('not used');
  }
  async *streamCited(req: CitedStreamRequest): AsyncIterable<CitedStreamEvent> {
    FakeCitedModel.last = req;
    if (this.behaviour === 'fail') throw new AiError('overloaded', 'busy', true);
    const first = 'Osmosis moves water toward more solute. ';
    const second = 'Printing spread books.';
    yield { type: 'text', text: first };
    if (this.behaviour === 'abort') throw new AiError('aborted', 'stopped');
    yield { type: 'text', text: second };
    const record = {
      feature: req.feature,
      provider: 'fake',
      model: 'fake-model',
      promptId: req.promptId,
      promptVersion: req.promptVersion,
      usage: { inputTokens: 900, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: 0.004,
      latencyMs: 5,
      stopReason: 'end_turn',
      status: 'ok' as const,
      errorCode: null,
    };
    await this.observer(record);
    const r0 = req.results[0]!;
    const r1 = req.results[1];
    yield {
      type: 'done',
      record,
      blocks: [
        { text: first, citations: [{ resultIndex: 0, startBlock: 0, endBlock: 1, citedText: r0.blocks[0]! }] },
        {
          text: second,
          citations: [
            ...(r1 ? [{ resultIndex: 1, startBlock: 0, endBlock: 1, citedText: r1.blocks[0]! }] : []),
            { resultIndex: 0, startBlock: 0, endBlock: 1, citedText: 'Something the source never said.' },
          ],
        },
      ],
    };
  }
}

let db: Db;
const now = new Date('2026-12-22T12:00:00Z');
const blobs = new MemoryBlobStore();
const ctx = (behaviour: 'cite' | 'fail' | 'abort' = 'cite', over: Partial<ServiceContext> = {}): ServiceContext => ({
  db,
  createTextModel: (observer) => new FakeCitedModel(observer, behaviour),
  now: () => now,
  blobs,
  embedder: null,
  ...over,
});

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

async function drain(c: ServiceContext) {
  const handlers = { 'source.ingest': JOB_HANDLERS['source.ingest']! };
  for (let i = 0; i < 20; i++) if ((await runNextJob(c, { workerId: `t-${randomUUID()}`, handlers, retryBaseMs: 1 })).status === 'idle') return;
}

const OSMOSIS = 'Osmosis moves water across a membrane toward the side with more solute. A cell in pure water swells. A cell in salty water shrinks.\n\n'.repeat(3);
const PRINTING = 'The printing press spread books across Europe quickly. Literacy rose in the following century. Osmosis was not understood until much later.\n\n'.repeat(3);

async function notebook(userId: string) {
  const c = ctx();
  const { id } = await researchService.createNotebook(c, userId, { title: 'Reading list' });
  await researchService.addPastedText(c, userId, id, { title: 'Osmosis notes', text: OSMOSIS });
  await researchService.addPastedText(c, userId, id, { title: 'Printing history', text: PRINTING });
  await drain(c);
  return id;
}

async function collect(stream: AsyncIterable<ResearchStreamEvent>) {
  const events: ResearchStreamEvent[] = [];
  for await (const e of stream) events.push(e);
  return events;
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('answering questions from sources', () => {
  it('answers with checked citations that point into the source text', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const turn = await researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'How does osmosis work?', mode: 'ask' });
    const events = await collect(turn.stream());
    expect(events[0]).toMatchObject({ type: 'start' });
    expect((events[0] as { passages: number }).passages).toBeGreaterThan(0);
    const done = events.at(-1) as Extract<ResearchStreamEvent, { type: 'done' }>;
    expect(done).toMatchObject({ type: 'done', status: 'complete', dropped: 1 });
    expect(done.content).toMatch(/^Osmosis moves water toward more solute\.\[\[1\]\] Printing spread books\.(\[\[2\]\])?$/);

    // The passages were sent as sentence blocks, titled by source.
    const sent = FakeCitedModel.last!;
    expect(sent.results[0]!.title).toMatch(/Osmosis notes|Printing history/);
    expect(sent.results[0]!.blocks.length).toBeGreaterThan(1);
    expect(sent.question).toContain('<question>\nHow does osmosis work?\n</question>');

    const view = await researchAnswerService.getConversation(ctx(), user, notebookId);
    expect(view).toMatchObject({ available: true, hasReadySources: true, full: false });
    expect(view.messages.map((m) => [m.role, m.status])).toEqual([
      ['user', 'complete'],
      ['assistant', 'complete'],
    ]);
    const answer = view.messages[1]!;
    expect(answer.dropped).toBe(1);
    const c1 = answer.citations[0]!;
    const text = await db.selectFrom('source_texts').select('text').where('source_id', '=', c1.sourceId!).executeTakeFirstOrThrow();
    expect(text.text.slice(c1.at, c1.at + c1.len)).toBe(c1.quote);
    // Billed through the ledger.
    const ledger = await db.selectFrom('ai_requests').select(['feature', 'prompt_id']).where('user_id', '=', user).execute();
    expect(ledger).toContainEqual({ feature: 'research_answer', prompt_id: 'research_answer' });
  });

  it('sends earlier answers as context without markers, and keeps citations when a source is removed', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    await collect((await researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'How does osmosis work?' })).stream());
    await collect((await researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'and in salty water?', mode: 'summarise' })).stream());
    const sent = FakeCitedModel.last!;
    expect(sent.history.map((h) => h.role)).toEqual(['user', 'assistant']);
    expect(sent.history[1]!.content).not.toMatch(/\[\[/);
    expect(sent.question).toMatch(/summarise/i);

    const before = await researchAnswerService.getConversation(ctx(), user, notebookId);
    const cited = before.messages[1]!.citations[0]!;
    await researchService.removeSource(ctx(), user, cited.sourceId!);
    const after = await researchAnswerService.getConversation(ctx(), user, notebookId);
    expect(after.messages[1]!.citations[0]).toMatchObject({ sourceId: null, sourceTitle: cited.sourceTitle, quote: cited.quote });
  });

  it('keeps a stopped answer without citations, and records a failed one', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const stopped = await collect((await researchAnswerService.startTurn(ctx('abort'), user, notebookId, { content: 'How does osmosis work?' })).stream());
    expect(stopped.at(-1)).toMatchObject({ type: 'done', status: 'stopped', content: 'Osmosis moves water toward more solute. ', citations: [] });
    const failed = await collect((await researchAnswerService.startTurn(ctx('fail'), user, notebookId, { content: 'What about printing?' })).stream());
    expect(failed.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/busy/) });
    const view = await researchAnswerService.getConversation(ctx(), user, notebookId);
    expect(view.messages.filter((m) => m.role === 'assistant').map((m) => m.status)).toEqual(['stopped', 'failed']);
  });

  it('refuses questions it cannot answer honestly, and checks ownership and input', async () => {
    const user = await newUser();
    const other = await newUser();
    const notebookId = await notebook(user);
    await expect(researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'zebras quagga okapi' })).rejects.toMatchObject({ code: 'conflict', message: /Nothing in this notebook/ });
    await expect(researchAnswerService.startTurn(ctx(), user, notebookId, { content: ' ' })).rejects.toMatchObject({ code: 'validation' });
    await expect(researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'osmosis', mode: 'poem' })).rejects.toMatchObject({ code: 'validation' });
    await expect(researchAnswerService.startTurn(ctx(), other, notebookId, { content: 'osmosis' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(researchAnswerService.getConversation(ctx(), other, notebookId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(researchAnswerService.startTurn(ctx('cite', { createTextModel: null }), user, notebookId, { content: 'osmosis' })).rejects.toMatchObject({ code: 'ai_unavailable' });

    const empty = await researchService.createNotebook(ctx(), user, { title: 'Empty' });
    await expect(researchAnswerService.startTurn(ctx(), user, empty.id, { content: 'osmosis' })).rejects.toMatchObject({ code: 'conflict', message: /finished processing/ });

    await asSystem(db, (tx) => ops.addQuotaUsage(tx, user, '2026-12-01', 50, 5));
    await expect(researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'osmosis' })).rejects.toMatchObject({ code: 'quota_exceeded' });
  });

  it('rates, exports and clears the conversation', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const turn = await researchAnswerService.startTurn(ctx(), user, notebookId, { content: 'How does osmosis work?' });
    await collect(turn.stream());
    await researchAnswerService.setFeedback(ctx(), user, { messageId: turn.assistantMessageId, feedback: 1 });
    await expect(researchAnswerService.setFeedback(ctx(), user, { messageId: turn.userMessageId, feedback: 1 })).rejects.toMatchObject({ code: 'not_found' });

    const exported = await asSystem(db, (tx) => userExport.collectUserData(tx, user));
    const nb = (exported.notebooks as { id: string; conversation: { role: string; feedback: number | null; citations: unknown[] }[] }[]).find((n) => n.id === notebookId)!;
    expect(nb.conversation).toHaveLength(2);
    expect(nb.conversation[1]).toMatchObject({ role: 'assistant', feedback: 1 });
    expect(nb.conversation[1]!.citations.length).toBeGreaterThan(0);

    await researchAnswerService.clearConversation(ctx(), user, notebookId);
    expect((await researchAnswerService.getConversation(ctx(), user, notebookId)).messages).toEqual([]);
    expect(await db.selectFrom('research_citations').select('id').where('user_id', '=', user).execute()).toEqual([]);
  });
});
