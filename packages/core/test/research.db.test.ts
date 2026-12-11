import { randomUUID } from 'node:crypto';
import { asSystem, asUser, createDb, research, userExport, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MemoryBlobStore, researchService, ServiceError, type ServiceContext } from '../src';
import { RESEARCH } from '../src/domain';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';
import { makeDocx, makePdf } from './fixtures/files';

let db: Db;
const now = new Date('2026-12-20T12:00:00Z');
const blobs = new MemoryBlobStore();
const ctx = (over: Partial<ServiceContext> = {}): ServiceContext => ({ db, createTextModel: null, now: () => now, blobs, ...over });
const enc = (s: string) => new TextEncoder().encode(s);

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

const KINDS = ['source.ingest', 'storage.purge'];
/** Runs research jobs (including retries) until none is waiting. */
async function drain(c: ServiceContext = ctx()) {
  const handlers = Object.fromEntries(KINDS.map((k) => [k, JOB_HANDLERS[k]!]));
  for (let i = 0; i < 50; i++) {
    const result = await runNextJob(c, { workerId: `test-${randomUUID()}`, handlers, retryBaseMs: 1 });
    if (result.status === 'idle') {
      const waiting = await db.selectFrom('generation_jobs').select('id').where('kind', 'in', KINDS).where('status', 'in', ['queued', 'running']).execute();
      if (waiting.length === 0) return;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
}

/** Uploads a file the way the browser does: start, send, finish. */
async function upload(userId: string, notebookId: string, fileName: string, bytes: Uint8Array) {
  const { sourceId, uploadUrl } = await researchService.startUpload(ctx(), userId, notebookId, { fileName, bytes: bytes.byteLength });
  expect(uploadUrl).toMatch(/^memory:\/\/upload\//);
  await blobs.put(`${userId}/${sourceId}`, bytes, 'application/octet-stream');
  await researchService.finishUpload(ctx(), userId, sourceId);
  return sourceId;
}

const sourceOf = (userId: string, sourceId: string) => asSystem(db, (tx) => research.getSource(tx, userId, sourceId));
const longText = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${'Osmosis moves water across a membrane toward the side with more solute. '.repeat(6)}`).join('\n\n');

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('notebooks', () => {
  it('creates, lists, renames and deletes notebooks, only for their owner', async () => {
    const owner = await newUser();
    const other = await newUser();
    await expect(researchService.createNotebook(ctx(), owner, { title: '  ' })).rejects.toMatchObject({ code: 'validation' });
    const { id } = await researchService.createNotebook(ctx(), owner, { title: 'Cell biology', description: 'Lecture notes' });
    let list = await researchService.listNotebooks(ctx(), owner);
    expect(list.notebooks).toEqual([expect.objectContaining({ id, title: 'Cell biology', description: 'Lecture notes', sourceCount: 0 })]);
    expect((await researchService.listNotebooks(ctx(), other)).notebooks).toEqual([]);
    await expect(researchService.getNotebook(ctx(), other, id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(researchService.updateNotebook(ctx(), other, id, { title: 'Mine now' })).rejects.toMatchObject({ code: 'not_found' });
    await researchService.updateNotebook(ctx(), owner, id, { title: 'Cells', description: '' });
    list = await researchService.listNotebooks(ctx(), owner);
    expect(list.notebooks[0]).toMatchObject({ title: 'Cells', description: null });
    await expect(researchService.deleteNotebook(ctx(), other, id)).rejects.toMatchObject({ code: 'not_found' });
    await researchService.deleteNotebook(ctx(), owner, id);
    expect((await researchService.listNotebooks(ctx(), owner)).notebooks).toEqual([]);
  });
});

describe('adding and reading sources', () => {
  it('uploads a PDF, processes it into chunks and opens the reader at a passage', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'Biology' });
    const pdf = makePdf([
      ['Chapter 1: Cells', 'Cells are the basic unit of life. Every living thing is made of one or more cells.'],
      ['Membranes control what enters and leaves a cell. They are made of a lipid bilayer.'],
    ]);
    const sourceId = await upload(user, notebookId, 'Biology notes.pdf', pdf);

    let view = await researchService.getNotebook(ctx(), user, notebookId);
    expect(view.sources[0]).toMatchObject({ id: sourceId, title: 'Biology notes', kind: 'pdf', status: 'pending', bytes: pdf.byteLength });

    await drain();
    view = await researchService.getNotebook(ctx(), user, notebookId);
    expect(view.sources[0]).toMatchObject({ status: 'ready', pages: 2, error: null });
    expect(view.sources[0]!.chunks).toBeGreaterThanOrEqual(1);
    expect(view.usedBytes).toBe(pdf.byteLength);

    const chunk = await db.selectFrom('document_chunks').selectAll().where('source_id', '=', sourceId).orderBy('ordinal').executeTakeFirstOrThrow();
    expect(chunk).toMatchObject({ user_id: user, ordinal: 0, page_start: 1 });
    const full = await db.selectFrom('source_texts').select('text').where('source_id', '=', sourceId).executeTakeFirstOrThrow();
    expect(full.text.slice(chunk.char_start, chunk.char_end)).toBe(chunk.text);

    const at = full.text.indexOf('Membranes');
    const reader = await researchService.getReader(ctx(), user, sourceId, { at: String(at), len: '9' });
    if (!reader.ready) throw new Error('not ready');
    expect(reader).toMatchObject({ parts: 2, index: 1, paged: true, part: { page: 2 } });
    expect(reader.text.slice(reader.highlight!.start, reader.highlight!.end)).toBe('Membranes');
    const first = await researchService.getReader(ctx(), user, sourceId, { part: '1' });
    expect(first.ready && first.text.startsWith('Chapter 1: Cells')).toBe(true);

    const other = await newUser();
    await expect(researchService.getReader(ctx(), other, sourceId, {})).rejects.toMatchObject({ code: 'not_found' });
    expect(await asUser(db, other, (tx) => tx.selectFrom('document_chunks').select('id').where('source_id', '=', sourceId).execute())).toEqual([]);

    expect(await researchService.getDownloadUrl(ctx(), user, sourceId)).toContain('name=Biology%20notes.pdf');

    const exported = await asUser(db, user, (tx) => userExport.collectUserData(tx, user));
    expect(exported.notebooks[0]!.sources[0]).toMatchObject({ title: 'Biology notes', text: full.text });
    expect(exported.notebooks[0]!.sources[0]!.chunks.length).toBe(view.sources[0]!.chunks);
  });

  it('adds pasted text, Word and Markdown files with their headings', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'Water' });
    await expect(researchService.addPastedText(ctx(), user, notebookId, { title: 'Too short', text: 'Hi' })).rejects.toMatchObject({ code: 'validation' });
    const { sourceId: pasted } = await researchService.addPastedText(ctx(), user, notebookId, { title: 'Osmosis', text: longText });
    const docx = await upload(user, notebookId, 'plants.docx', makeDocx(['# Photosynthesis', 'Plants turn light into chemical energy in their leaves.']));
    const md = await upload(user, notebookId, 'notes.md', enc('# Diffusion\n\nParticles spread from high to low concentration.\n\n## Rates\n\nWarmer is faster.'));
    await drain();

    const view = await researchService.getNotebook(ctx(), user, notebookId);
    expect(view.sources.map((s) => [s.kind, s.status])).toEqual([
      ['text', 'ready'],
      ['docx', 'ready'],
      ['md', 'ready'],
    ]);
    expect(view.sources[0]!.chunks).toBeGreaterThan(1);
    const pastedReader = await researchService.getReader(ctx(), user, pasted, {});
    expect(pastedReader.ready && pastedReader.paged).toBe(false);
    const docxReader = await researchService.getReader(ctx(), user, docx, {});
    expect(docxReader.ready && docxReader.outline).toEqual([{ title: 'Photosynthesis', level: 1, part: 1 }]);
    const mdReader = await researchService.getReader(ctx(), user, md, {});
    expect(mdReader.ready && mdReader.outline.map((o) => o.title)).toEqual(['Diffusion', 'Rates']);
    const chunk = await db.selectFrom('document_chunks').select('heading_path').where('source_id', '=', md).orderBy('ordinal').executeTakeFirstOrThrow();
    expect(chunk.heading_path).toEqual(['Diffusion']);
  });

  it('explains files it cannot use, and can try a failed one again', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'Problems' });
    await expect(researchService.startUpload(ctx(), user, notebookId, { fileName: 'tool.exe', bytes: 10 })).rejects.toMatchObject({ code: 'validation' });
    await expect(researchService.startUpload(ctx(), user, notebookId, { fileName: 'big.pdf', bytes: RESEARCH.maxFileBytes + 1 })).rejects.toThrow(/25 MB/);

    const fake = await upload(user, notebookId, 'fake.pdf', enc('just some text pretending to be a PDF'));
    const scanned = await upload(user, notebookId, 'scan.pdf', makePdf([[], [], []]));
    const original = await upload(user, notebookId, 'a.txt', enc('The same words twice. The same words twice.'));
    const copy = await upload(user, notebookId, 'b.txt', enc('The same words twice. The same words twice.'));
    await drain();

    expect((await sourceOf(user, fake))!).toMatchObject({ status: 'failed', error: expect.stringMatching(/isn’t a valid PDF/) });
    expect((await sourceOf(user, scanned))!).toMatchObject({ status: 'failed', error: expect.stringMatching(/no text layer/) });
    expect((await sourceOf(user, original))!.status).toBe('ready');
    expect((await sourceOf(user, copy))!).toMatchObject({ status: 'failed', error: expect.stringMatching(/already in the notebook as “a”/) });

    // A file that never arrived.
    const { sourceId: missing } = await researchService.startUpload(ctx(), user, notebookId, { fileName: 'lost.md', bytes: 100 });
    await expect(researchService.finishUpload(ctx(), user, missing)).rejects.toMatchObject({ code: 'conflict' });

    // Retry: the scanned file is replaced by a real one under the same path, then processed again.
    await blobs.put(`${user}/${scanned}`, makePdf([['A page that now has a proper text layer with enough words.']]), 'application/pdf');
    await researchService.retrySource(ctx(), user, scanned);
    await drain();
    expect((await sourceOf(user, scanned))!.status).toBe('ready');
    await expect(researchService.retrySource(ctx(), user, scanned)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('enforces the per-notebook and storage limits', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'Full' });
    await asSystem(db, async (tx) => {
      for (let i = 0; i < RESEARCH.maxSourcesPerNotebook; i++) {
        const id = randomUUID();
        await research.insertSource(tx, { id, notebookId, userId: user, kind: 'txt', title: `S${i}`, fileName: `s${i}.txt`, storagePath: `${user}/${id}`, bytes: 10, status: 'ready' });
      }
    });
    await expect(researchService.startUpload(ctx(), user, notebookId, { fileName: 'one-more.txt', bytes: 10 })).rejects.toThrow(/50 sources/);

    const { id: second } = await researchService.createNotebook(ctx(), user, { title: 'Second' });
    await asSystem(db, async (tx) => {
      for (let i = 0; i < 41; i++) {
        const id = randomUUID();
        await research.insertSource(tx, { id, notebookId: second, userId: user, kind: 'pdf', title: `Big ${i}`, fileName: `b${i}.pdf`, storagePath: `${user}/${id}`, bytes: RESEARCH.maxFileBytes, status: 'ready' });
      }
    });
    await expect(researchService.startUpload(ctx(), user, second, { fileName: 'x.pdf', bytes: 2 * 1024 * 1024 })).rejects.toThrow(/1 GB/);
  });

  it('refuses uploads clearly when storage is not configured', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'No storage' });
    const view = await researchService.getNotebook(ctx({ blobs: null }), user, notebookId);
    expect(view.uploadsEnabled).toBe(false);
    await expect(researchService.startUpload(ctx({ blobs: null }), user, notebookId, { fileName: 'a.txt', bytes: 5 })).rejects.toBeInstanceOf(ServiceError);
  });
});

describe('removing sources', () => {
  it('removes files with their source or notebook, and retries later if storage fails', async () => {
    const user = await newUser();
    const { id: notebookId } = await researchService.createNotebook(ctx(), user, { title: 'Temporary' });
    const a = await upload(user, notebookId, 'a.md', enc('# A\n\nSome words about apples.'));
    const b = await upload(user, notebookId, 'b.md', enc('# B\n\nSome words about bananas.'));
    await drain();
    expect(blobs.objects.has(`${user}/${a}`)).toBe(true);

    await researchService.removeSource(ctx(), user, a);
    expect(blobs.objects.has(`${user}/${a}`)).toBe(false);
    expect(await db.selectFrom('document_chunks').select('id').where('source_id', '=', a).execute()).toEqual([]);

    blobs.failRemovals = true;
    await researchService.deleteNotebook(ctx(), user, notebookId);
    blobs.failRemovals = false;
    expect(blobs.objects.has(`${user}/${b}`)).toBe(true);
    const job = await db.selectFrom('generation_jobs').select(['user_id', 'payload']).where('kind', '=', 'storage.purge').orderBy('created_at', 'desc').executeTakeFirstOrThrow();
    expect(job).toMatchObject({ user_id: null, payload: { paths: [`${user}/${b}`] } });
    await drain();
    expect(blobs.objects.has(`${user}/${b}`)).toBe(false);
  });
});
