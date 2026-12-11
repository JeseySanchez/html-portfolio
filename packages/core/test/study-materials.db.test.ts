import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type CitedStreamEvent, type CitedStreamRequest, type TextModel } from '@lumen/ai';
import { asSystem, asUser, createDb, studyMaterials, userExport, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MemoryBlobStore, researchService, studyMaterialService, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

/**
 * A stand-in for Claude: writes a short material citing the first block of the first and last
 * passages it was sent, plus one citation with altered text (which must be dropped).
 */
class FakeCitedModel implements TextModel {
  readonly provider = 'fake';
  static last: CitedStreamRequest | null = null;
  constructor(
    private readonly observer: AiObserver,
    private readonly behaviour: 'cite' | 'fail',
  ) {}
  generateStructured(): never {
    throw new Error('not used');
  }
  async *streamText(): AsyncIterable<string> {
    throw new Error('not used');
  }
  async *streamCited(req: CitedStreamRequest): AsyncIterable<CitedStreamEvent> {
    FakeCitedModel.last = req;
    if (this.behaviour === 'fail') throw new AiError('refused', 'refused', false);
    const first = '## Water\n\nOsmosis moves water toward the side with more dissolved solute, and cells swell or shrink as a result. ';
    const second = '\n\n## Print\n\nThe printing press spread books across Europe and literacy rose in the following century afterwards.';
    yield { type: 'text', text: first };
    yield { type: 'text', text: second };
    const record = {
      feature: req.feature,
      provider: 'fake',
      model: 'fake-model',
      promptId: req.promptId,
      promptVersion: req.promptVersion,
      usage: { inputTokens: 9000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: 0.04,
      latencyMs: 5,
      stopReason: 'end_turn',
      status: 'ok' as const,
      errorCode: null,
    };
    await this.observer(record);
    const last = req.results.length - 1;
    yield {
      type: 'done',
      record,
      blocks: [
        { text: first, citations: [{ resultIndex: 0, startBlock: 0, endBlock: 1, citedText: req.results[0]!.blocks[0]! }] },
        {
          text: second,
          citations: [
            { resultIndex: last, startBlock: 0, endBlock: 1, citedText: req.results[last]!.blocks[0]! },
            { resultIndex: 0, startBlock: 0, endBlock: 1, citedText: 'Something the source never said.' },
          ],
        },
      ],
    };
  }
}

let db: Db;
const now = new Date('2026-12-23T12:00:00Z');
const blobs = new MemoryBlobStore();
const ctx = (behaviour: 'cite' | 'fail' = 'cite', over: Partial<ServiceContext> = {}): ServiceContext => ({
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

async function drain(c: ServiceContext, kind: string) {
  const handlers = { [kind]: JOB_HANDLERS[kind]! };
  for (let i = 0; i < 20; i++) if ((await runNextJob(c, { workerId: `t-${randomUUID()}`, handlers, retryBaseMs: 1 })).status === 'idle') return;
}

// Long enough to make several overlapping chunks.
const OSMOSIS = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}. Osmosis moves water across a membrane toward the side with more solute. A cell in pure water swells, while a cell in salty water shrinks.`).join('\n\n');
const PRINTING = 'The printing press spread books across Europe quickly. Literacy rose in the following century.\n\n'.repeat(3);

async function notebook(userId: string) {
  const c = ctx();
  const { id } = await researchService.createNotebook(c, userId, { title: 'Reading list' });
  await researchService.addPastedText(c, userId, id, { title: 'Osmosis notes', text: OSMOSIS });
  await researchService.addPastedText(c, userId, id, { title: 'Printing history', text: PRINTING });
  await drain(c, 'source.ingest');
  return id;
}

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('study materials', () => {
  it('reads the chosen sources whole and keeps only checked citations', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const panel = await studyMaterialService.getMaterialsPanel(ctx(), user, notebookId);
    expect(panel).toMatchObject({ available: true, materials: [], room: 50 });
    expect(panel.sources.map((s) => s.title)).toEqual(['Osmosis notes', 'Printing history']);
    expect(panel.defaultSourceIds).toEqual(panel.sources.map((s) => s.id));

    const { id } = await studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'summary', sourceIds: panel.defaultSourceIds, focus: '  membranes  ' });
    expect((await studyMaterialService.getMaterialLive(ctx(), user, id)).state).toBe('queued');
    await drain(ctx(), 'material.generate');

    // Every source was sent whole, as contiguous non-overlapping passages in reading order.
    const sent = FakeCitedModel.last!;
    const osmosisText = await db.selectFrom('source_texts').select('text').where('source_id', '=', panel.sources[0]!.id).executeTakeFirstOrThrow();
    const osmosisResults = sent.results.filter((r) => r.title.startsWith('Osmosis notes'));
    expect(osmosisResults.length).toBeGreaterThan(1);
    expect(osmosisResults.map((r) => r.blocks.join('')).join('')).toBe(osmosisText.text);
    expect(sent.results.at(-1)!.title).toMatch(/^Printing history/);
    expect(sent.question).toContain('<focus>\nmembranes\n</focus>');
    expect(sent.question).toContain('"Osmosis notes", "Printing history"');

    const view = await studyMaterialService.getMaterial(ctx(), user, id);
    expect(view.live).toEqual({ state: 'ready' });
    expect(view.material).toMatchObject({ kind: 'summary', title: 'Summary: Reading list', focus: 'membranes', dropped: 1, edited: false, removedSources: 0 });
    expect(view.material.content).toMatch(/^## Water\n\nOsmosis moves [^\n]*\[\[1\]\] ?\n\n## Print\n\n[^\n]*\[\[2\]\]$/);
    expect(view.citations.map((c) => c.sourceTitle)).toEqual(['Osmosis notes', 'Printing history']);
    for (const c of view.citations) {
      const text = await db.selectFrom('source_texts').select('text').where('source_id', '=', c.sourceId!).executeTakeFirstOrThrow();
      expect(text.text.slice(c.at, c.at + c.len)).toBe(c.quote);
    }
    const ledger = await db.selectFrom('ai_requests').select(['feature', 'prompt_id']).where('user_id', '=', user).execute();
    expect(ledger).toContainEqual({ feature: 'study_material', prompt_id: 'study_material' });
    expect((await studyMaterialService.getMaterialsPanel(ctx(), user, notebookId)).materials).toMatchObject([{ id, state: 'ready', kindLabel: 'Summary', sourceCount: 2 }]);
  });

  it('shows a failure and makes it again on request', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const sources = (await studyMaterialService.getMaterialsPanel(ctx(), user, notebookId)).sources;
    const { id } = await studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'glossary', sourceIds: [sources[1]!.id] });
    await drain(ctx('fail'), 'material.generate');
    const live = await studyMaterialService.getMaterialLive(ctx(), user, id);
    expect(live.state).toBe('failed');
    await expect(studyMaterialService.updateMaterial(ctx(), user, id, { title: 'x', content: 'y' })).rejects.toMatchObject({ code: 'conflict' });

    await studyMaterialService.retryMaterial(ctx(), user, id);
    await expect(studyMaterialService.retryMaterial(ctx(), user, id)).rejects.toMatchObject({ code: 'conflict' });
    await drain(ctx(), 'material.generate');
    const view = await studyMaterialService.getMaterial(ctx(), user, id);
    expect(view.live.state).toBe('ready');
    expect(view.material.title).toBe('Glossary: Printing history');
  });

  it('checks the request', async () => {
    const user = await newUser();
    const other = await newUser();
    const notebookId = await notebook(user);
    const otherNotebook = await notebook(other);
    const theirs = (await studyMaterialService.getMaterialsPanel(ctx(), other, otherNotebook)).sources[0]!.id;
    await expect(studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'summary', sourceIds: [theirs] })).rejects.toMatchObject({ code: 'validation' });
    await expect(studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'poem', sourceIds: [theirs] })).rejects.toMatchObject({ code: 'validation' });
    await expect(studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'summary', sourceIds: [] })).rejects.toMatchObject({ code: 'validation' });
    await expect(studyMaterialService.requestMaterial(ctx(), user, otherNotebook, { kind: 'summary', sourceIds: [theirs] })).rejects.toMatchObject({ code: 'not_found' });
    const mine = (await studyMaterialService.getMaterialsPanel(ctx(), user, notebookId)).sources[0]!.id;
    await expect(
      studyMaterialService.requestMaterial(ctx('cite', { createTextModel: undefined }), user, notebookId, { kind: 'summary', sourceIds: [mine] }),
    ).rejects.toMatchObject({ code: 'ai_unavailable' });
  });

  it('lets the learner edit, export and delete their own materials only', async () => {
    const user = await newUser();
    const other = await newUser();
    const notebookId = await notebook(user);
    const sources = (await studyMaterialService.getMaterialsPanel(ctx(), user, notebookId)).sources;
    const { id } = await studyMaterialService.requestMaterial(ctx(), user, notebookId, { kind: 'outline', sourceIds: sources.map((s) => s.id) });
    await drain(ctx(), 'material.generate');

    await expect(studyMaterialService.updateMaterial(ctx(), user, id, { title: ' ', content: 'x' })).rejects.toMatchObject({ code: 'validation' });
    await studyMaterialService.updateMaterial(ctx(), user, id, { title: 'My outline', content: '- Osmosis[[1]]\n- My own note' });
    const edited = await studyMaterialService.getMaterial(ctx(), user, id);
    expect(edited.material).toMatchObject({ title: 'My outline', content: '- Osmosis[[1]]\n- My own note', edited: true });
    expect(edited.citations).toHaveLength(2);

    // Another learner can't see, edit or delete it, even directly through RLS.
    await expect(studyMaterialService.getMaterial(ctx(), other, id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(studyMaterialService.deleteMaterial(ctx(), other, id)).rejects.toMatchObject({ code: 'not_found' });
    expect(await asUser(db, other, (tx) => studyMaterials.updateMaterial(tx, id, { title: 'mine now', content: 'x', edited: true }))).toBe(false);
    expect(await asUser(db, other, (tx) => tx.selectFrom('study_material_citations').select('id').where('material_id', '=', id).execute())).toEqual([]);
    // The learner can't write the generated fields themselves.
    await expect(asUser(db, user, (tx) => tx.updateTable('study_materials').set({ status: 'pending' }).where('id', '=', id).execute())).rejects.toThrow(/permission denied/);

    const exported = await asSystem(db, (tx) => userExport.collectUserData(tx, user));
    const nb = (exported.notebooks as { id: string; study_materials: { title: string; citations: unknown[] }[] }[]).find((n) => n.id === notebookId)!;
    expect(nb.study_materials).toMatchObject([{ title: 'My outline' }]);
    expect(nb.study_materials[0]!.citations).toHaveLength(2);

    // Removing a source keeps its citations as text, without links.
    await researchService.removeSource(ctx(), user, sources[1]!.id);
    const after = await studyMaterialService.getMaterial(ctx(), user, id);
    expect(after.citations.find((c) => c.sourceTitle === 'Printing history')).toMatchObject({ sourceId: null });
    expect(after.material.removedSources).toBe(1);

    expect(await studyMaterialService.deleteMaterial(ctx(), user, id)).toEqual({ notebookId });
    await expect(studyMaterialService.getMaterial(ctx(), user, id)).rejects.toMatchObject({ code: 'not_found' });
  });
});
