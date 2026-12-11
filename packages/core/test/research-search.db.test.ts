import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type Embedder } from '@lumen/ai';
import { asSystem, createDb, ops, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MemoryBlobStore, researchService, type ServiceContext } from '../src';
import { JOB_HANDLERS, enqueueMissingEmbeddings, runNextJob } from '../src/jobs';

/**
 * A stand-in for the embedding model: each dimension is a small "concept", so texts about the same
 * thing in different words end up close together, and the test can check search by meaning.
 */
const CONCEPTS = [
  ['water', 'osmosis', 'fluid', 'solute', 'membrane', 'wall', 'pass', 'diffus'],
  ['print', 'press', 'book', 'gutenberg', 'publish'],
  ['war', 'battle', 'army', 'soldier'],
];
function fakeVector(text: string) {
  const v = new Array<number>(1024).fill(0);
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  for (const w of words) CONCEPTS.forEach((keys, i) => keys.some((k) => w.includes(k)) && (v[i]! += 1));
  v[1023] = 0.05; // never a zero vector
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
}

class FakeEmbedder implements Embedder {
  readonly provider = 'fake';
  readonly dimensions = 1024;
  calls = 0;
  constructor(
    readonly model: string,
    private readonly observer: AiObserver,
    private readonly fail = false,
  ) {}
  async embed(texts: string[], _type: 'document' | 'query', feature: 'source_embedding' | 'search_query_embedding') {
    this.calls++;
    if (this.fail) throw new AiError('overloaded', 'down', true);
    const tokens = texts.join(' ').length;
    await this.observer({
      feature,
      provider: 'fake',
      model: this.model,
      promptId: 'embedding',
      promptVersion: 1,
      usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: 0.0001,
      latencyMs: 1,
      stopReason: null,
      status: 'ok',
      errorCode: null,
    });
    return { vectors: texts.map(fakeVector), tokens };
  }
}

let db: Db;
const now = new Date('2026-12-21T12:00:00Z');
const blobs = new MemoryBlobStore();
const MODEL = 'fake-embed';
const withEmbedder = (fail = false): ServiceContext['embedder'] => ({ model: MODEL, create: (o) => new FakeEmbedder(MODEL, o, fail) });
const ctx = (over: Partial<ServiceContext> = {}): ServiceContext => ({ db, createTextModel: null, now: () => now, blobs, embedder: withEmbedder(), ...over });

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

const KINDS = ['source.ingest', 'source.embed'];
async function drain(c: ServiceContext = ctx()) {
  const handlers = Object.fromEntries(KINDS.map((k) => [k, JOB_HANDLERS[k]!]));
  for (let i = 0; i < 50; i++) {
    const result = await runNextJob(c, { workerId: `test-${randomUUID()}`, handlers, retryBaseMs: 1 });
    if (result.status === 'idle') return;
  }
}

const OSMOSIS = Array.from({ length: 12 }, (_, i) => `Section ${i}. Osmosis moves water across a semi-permeable membrane toward the side with more solute. `.repeat(5)).join('\n\n');
const PRINTING = Array.from({ length: 12 }, (_, i) => `Part ${i}. Gutenberg’s printing press spread books across Europe in the fifteenth century. `.repeat(5)).join('\n\n');

async function notebookWithSources(userId: string, c: ServiceContext = ctx()) {
  const { id } = await researchService.createNotebook(c, userId, { title: 'Mixed reading' });
  await researchService.addPastedText(c, userId, id, { title: 'Osmosis notes', text: OSMOSIS });
  await researchService.addPastedText(c, userId, id, { title: 'History of printing', text: PRINTING });
  await drain(c);
  return id;
}

const chunkStats = (notebookId: string) =>
  db
    .selectFrom('document_chunks')
    .select((eb) => [eb.fn.countAll<string>().as('total'), eb.fn.count<string>('embedding').as('embedded')])
    .where('notebook_id', '=', notebookId)
    .executeTakeFirstOrThrow()
    .then((r) => ({ total: Number(r.total), embedded: Number(r.embedded) }));

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('indexing sources for search', () => {
  it('embeds every passage after ingest and bills the learner', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user);
    const stats = await chunkStats(notebookId);
    expect(stats.total).toBeGreaterThan(2);
    expect(stats.embedded).toBe(stats.total);
    const models = await db.selectFrom('document_chunks').select('embedding_model').distinct().where('notebook_id', '=', notebookId).execute();
    expect(models).toEqual([{ embedding_model: MODEL }]);
    const ledger = await db.selectFrom('ai_requests').select(['feature', 'status']).where('user_id', '=', user).execute();
    expect(ledger.length).toBeGreaterThan(0);
    expect(ledger.every((r) => r.feature === 'source_embedding' && r.status === 'ok')).toBe(true);
  });

  it('queues no indexing when no embedding model is configured, and the backfill catches up later', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user, ctx({ embedder: null }));
    expect((await chunkStats(notebookId)).embedded).toBe(0);
    const jobs = await db.selectFrom('generation_jobs').select('id').where('user_id', '=', user).where('kind', '=', 'source.embed').execute();
    expect(jobs).toEqual([]);

    expect(await enqueueMissingEmbeddings(ctx({ embedder: null }))).toBe(0);
    const queued = await enqueueMissingEmbeddings(ctx());
    expect(queued).toBeGreaterThanOrEqual(2);
    // Already queued: a second run adds nothing for these sources.
    const again = await enqueueMissingEmbeddings(ctx());
    const mine = await db.selectFrom('generation_jobs').select('id').where('user_id', '=', user).where('kind', '=', 'source.embed').execute();
    expect(mine).toHaveLength(2);
    expect(again).toBeLessThanOrEqual(queued - 2);
    await drain();
    const stats = await chunkStats(notebookId);
    expect(stats.embedded).toBe(stats.total);
  });

  it('stops at the monthly budget, leaving the source searchable by words', async () => {
    const user = await newUser();
    await asSystem(db, (tx) => ops.addQuotaUsage(tx, user, '2026-12-01', 5, 5));
    const notebookId = await notebookWithSources(user);
    expect((await chunkStats(notebookId)).embedded).toBe(0);
    const jobs = await db.selectFrom('generation_jobs').select(['status', 'result_ref']).where('user_id', '=', user).where('kind', '=', 'source.embed').execute();
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.status === 'succeeded')).toBe(true);

    const found = await researchService.searchNotebook(ctx(), user, notebookId, 'osmosis');
    expect(found.meaning).toEqual({ used: false, note: 'not_indexed' });
    expect(found.results.length).toBeGreaterThan(0);
  });
});

describe('searchNotebook', () => {
  it('finds passages by their words, with highlights and a link target', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user);
    const res = await researchService.searchNotebook(ctx(), user, notebookId, '  Gutenberg   press ');
    expect(res.query).toBe('Gutenberg press');
    expect(res.meaning).toEqual({ used: true, note: null });
    expect(res.coverage.embedded).toBe(res.coverage.total);
    expect(res.results.length).toBeGreaterThan(0);
    const top = res.results[0]!;
    expect(top).toMatchObject({ sourceTitle: 'History of printing', sourceKind: 'text' });
    expect(top.matchedBy).toContain('words');
    expect(top.snippet.highlights.map((h) => top.snippet.text.slice(h.start, h.end).toLowerCase())).toEqual(expect.arrayContaining(['gutenberg', 'press']));
    // Words-and-meaning matches from the other source never outrank it.
    expect(res.results.filter((r) => r.matchedBy.includes('words')).every((r) => r.sourceTitle === 'History of printing')).toBe(true);

    // The link target is the snippet's place in the source's text.
    const text = await db.selectFrom('source_texts').select('text').where('source_id', '=', top.sourceId).executeTakeFirstOrThrow();
    expect(text.text.slice(top.at, top.at + top.len)).toBe(top.snippet.text);
  });

  it('finds passages by meaning when no word matches', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user);
    const res = await researchService.searchNotebook(ctx(), user, notebookId, 'how do fluids diffuse through walls');
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0]).toMatchObject({ sourceTitle: 'Osmosis notes', matchedBy: ['meaning'] });
    expect(res.results[0]!.snippet.highlights).toEqual([]);
    // Without the meaning list, the same question finds nothing.
    const wordsOnly = await researchService.searchNotebook(ctx({ embedder: null }), user, notebookId, 'how do fluids diffuse through walls');
    expect(wordsOnly).toMatchObject({ results: [], meaning: { used: false, note: 'not_configured' } });
  });

  it('falls back to words when the embedding service fails or the budget is spent', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user);
    const failing = await researchService.searchNotebook(ctx({ embedder: withEmbedder(true) }), user, notebookId, 'osmosis');
    expect(failing.meaning).toEqual({ used: false, note: 'unavailable' });
    expect(failing.results[0]).toMatchObject({ sourceTitle: 'Osmosis notes', matchedBy: ['words'] });

    await asSystem(db, (tx) => ops.addQuotaUsage(tx, user, '2026-12-01', 50, 5));
    const broke = await researchService.searchNotebook(ctx(), user, notebookId, 'osmosis');
    expect(broke.meaning).toEqual({ used: false, note: 'over_budget' });
    expect(broke.results.length).toBeGreaterThan(0);
  });

  it('validates the query and keeps notebooks private', async () => {
    const user = await newUser();
    const other = await newUser();
    const notebookId = await notebookWithSources(user);
    await expect(researchService.searchNotebook(ctx(), user, notebookId, ' a ')).rejects.toMatchObject({ code: 'validation', fieldErrors: { q: [expect.any(String)] } });
    await expect(researchService.searchNotebook(ctx(), user, notebookId, 'x'.repeat(301))).rejects.toMatchObject({ code: 'validation' });
    await expect(researchService.searchNotebook(ctx(), other, notebookId, 'osmosis')).rejects.toMatchObject({ code: 'not_found' });
    await expect(researchService.searchNotebook(ctx(), user, 'not-a-uuid', 'osmosis')).rejects.toMatchObject({ code: 'not_found' });
    // Search syntax is parsed, never executed.
    const odd = await researchService.searchNotebook(ctx(), user, notebookId, `"osmosis" -press OR ' ; drop table sources; --`);
    expect(Array.isArray(odd.results)).toBe(true);
  });

  it('searches only sources that finished processing', async () => {
    const user = await newUser();
    const notebookId = await notebookWithSources(user);
    await researchService.addPastedText(ctx(), user, notebookId, { title: 'Pending', text: 'Osmosis appears in this pending source too, many times over. '.repeat(5) });
    const res = await researchService.searchNotebook(ctx(), user, notebookId, 'osmosis');
    expect(res.results.every((r) => r.sourceTitle !== 'Pending')).toBe(true);
  });
});
