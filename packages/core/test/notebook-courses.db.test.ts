import { randomUUID } from 'node:crypto';
import type { AiObserver, AiRequestRecord, CitedStreamEvent, CitedStreamRequest, StructuredRequest, TextModel, TextStreamRequest } from '@lumen/ai';
import { createDb, curriculum, userExport, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { z } from 'zod';
import { curriculumService, lessonsService, MemoryBlobStore, notebookCoursesService, researchService, type ServiceContext } from '../src';
import { JOB_HANDLERS, runNextJob } from '../src/jobs';

/**
 * A stand-in for Claude. It designs a course from the numbered passages it was sent (naming a passage
 * that doesn't exist the first time, which the repair round fixes), writes lessons from sources citing
 * the first passage it was given (plus one citation with altered text, which must be dropped), and
 * writes ordinary lessons as plain text.
 */
type Passage = { n: number; title: string };
const structured: StructuredRequest<z.ZodType>[] = [];
const cited: CitedStreamRequest[] = [];
const plain: TextStreamRequest[] = [];

function passagesOf(req: StructuredRequest<z.ZodType>): Passage[] {
  return [...req.payload.context!.matchAll(/=== Passage (\d+) \(([^,)]*)/g)].map((m) => ({ n: Number(m[1]), title: m[2]! }));
}

const objective = (statement: string, concepts: string[]) => ({ statement, bloom_level: 'understand' as const, concepts });

function courseFor(req: StructuredRequest<z.ZodType>, broken: boolean) {
  const ns = passagesOf(req).map((p) => p.n);
  const odd = ns.filter((n) => n % 2 === 1);
  const even = ns.filter((n) => n % 2 === 0);
  return {
    title: 'How cells handle water',
    description: 'From your reading list: osmosis and the printing press.',
    level_from: 1,
    level_to: 3,
    concepts: [
      { key: 'osmosis-basics', name: 'Osmosis', summary: 'Water moves toward more solute.', difficulty: 2 },
      { key: 'printing-spread', name: 'The spread of printing', summary: 'Books spread quickly.', difficulty: 2 },
    ],
    assumed_prior_knowledge: [],
    prerequisites: [{ concept: 'printing-spread', requires: 'osmosis-basics' }],
    modules: [
      {
        title: 'Water and cells',
        summary: 'Why cells swell and shrink.',
        milestone: false,
        lessons: [
          { title: 'What osmosis does', kind: 'lesson', est_minutes: 15, objectives: [objective('Explain osmosis', ['osmosis-basics'])], passages: broken ? [...odd, 999] : odd },
          { title: 'Practise osmosis', kind: 'exercise', est_minutes: 10, objectives: [objective('Predict what a cell does', ['osmosis-basics'])], passages: [] },
        ],
      },
      {
        title: 'Books',
        summary: 'How printing spread.',
        milestone: true,
        lessons: [{ title: 'Printing spreads', kind: 'lesson', est_minutes: 15, objectives: [objective('Describe how printing spread', ['printing-spread'])], passages: even.length ? even : odd }],
      },
    ],
  };
}

const LESSON_TEXT = `## Why it matters\n\n${'Water moves across a membrane toward the side with more dissolved solute, which is why cells change size. '.repeat(10)}`;

function record(req: { feature: string; promptId: string; promptVersion: number }): AiRequestRecord {
  return {
    feature: req.feature as AiRequestRecord['feature'],
    provider: 'test',
    model: 'claude-opus-5-5',
    promptId: req.promptId,
    promptVersion: req.promptVersion,
    usage: { inputTokens: 20000, outputTokens: 2000, cacheReadTokens: 0, cacheWriteTokens: 0 },
    costUsd: 0.1,
    latencyMs: 5,
    stopReason: 'end_turn',
    status: 'ok',
    errorCode: null,
  };
}

const factory = (observer: AiObserver): TextModel => ({
  provider: 'test',
  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>) {
    const r = req as unknown as StructuredRequest<z.ZodType>;
    structured.push(r);
    const rec = record(req);
    await observer(rec);
    return { data: courseFor(r, req.payload.messages.length === 1) as z.infer<S>, record: rec };
  },
  async *streamText(req: TextStreamRequest) {
    plain.push(req);
    yield LESSON_TEXT;
    await observer(record(req));
  },
  async *streamCited(req: CitedStreamRequest): AsyncIterable<CitedStreamEvent> {
    cited.push(req);
    yield { type: 'text', text: LESSON_TEXT };
    const rec = record(req);
    await observer(rec);
    yield {
      type: 'done',
      record: rec,
      blocks: [
        {
          text: LESSON_TEXT,
          citations: [
            { resultIndex: 0, startBlock: 0, endBlock: 1, citedText: req.results[0]!.blocks[0]! },
            { resultIndex: 0, startBlock: 0, endBlock: 1, citedText: 'Something the source never said.' },
          ],
        },
      ],
    };
  },
});

let db: Db;
const clock = new Date('2026-12-25T09:00:00Z');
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

describe('a course from a notebook', () => {
  it('designs a draft path from the sources, writes its lessons from their passages with checked citations, and survives source removal', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    let panel = await notebookCoursesService.getCoursePanel(ctx(), user, notebookId);
    expect(panel).toMatchObject({ available: true, courses: [], job: null, busy: false });
    expect(panel.sources.map((s) => s.title)).toEqual(['Osmosis notes', 'Printing history']);

    // Requests are checked.
    const valid = { sourceIds: panel.defaultSourceIds, currentLevel: 1, targetLevel: 3, focus: '  water  ' };
    await expect(notebookCoursesService.requestCourse(ctx(), user, notebookId, { ...valid, targetLevel: 1 })).rejects.toMatchObject({ code: 'validation' });
    await expect(notebookCoursesService.requestCourse(ctx(), user, notebookId, { ...valid, sourceIds: [randomUUID()] })).rejects.toMatchObject({ code: 'validation' });
    await expect(notebookCoursesService.requestCourse(ctx({ createTextModel: null }), user, notebookId, valid)).rejects.toMatchObject({ code: 'ai_unavailable' });
    const other = await newUser();
    await expect(notebookCoursesService.requestCourse(ctx(), other, notebookId, valid)).rejects.toMatchObject({ code: 'not_found' });

    const { jobId } = await notebookCoursesService.requestCourse(ctx(), user, notebookId, valid);
    // One path or course at a time, as for paths.
    await expect(notebookCoursesService.requestCourse(ctx(), user, notebookId, valid)).rejects.toMatchObject({ code: 'conflict' });
    expect((await notebookCoursesService.getCoursePanel(ctx(), user, notebookId)).job).toMatchObject({ id: jobId, status: 'queued' });
    expect((await curriculumService.listGenerations(ctx(), user)).map((g) => g.id)).toEqual([jobId]);

    await drain('notebook_course.generate');
    const job = await curriculumService.getGeneration(ctx(), user, jobId);
    expect(job.status).toBe('succeeded');
    const pathId = (job.result_ref as { pathId: string }).pathId;
    // The sources went whole as one cached block of numbered passages; a passage that doesn't exist was sent back once.
    expect(structured).toHaveLength(2);
    expect(structured[0]!.payload.context).toContain('=== Passage 1 (Osmosis notes');
    expect(structured[0]!.payload.messages[0]!.content).toContain('<focus>\nwater\n</focus>');
    expect(structured[1]!.payload.messages.at(-1)!.content).toContain('names passages that don\'t exist (999)');

    // A draft path that remembers its notebook, with each lesson's passages; the exercise practises the lesson before it.
    const tree = (await curriculum.getPathTree(db, pathId))!;
    expect(tree).toMatchObject({ status: 'draft', notebook_id: notebookId, notebook_title: 'Reading list', title: 'How cells handle water' });
    const lessonIds = tree.modules.flatMap((m) => m.lessons.map((l) => l.id));
    const passagesOf = async (lessonId: string) => (await db.selectFrom('lesson_passages').select(['chunk_id', 'position']).where('lesson_id', '=', lessonId).orderBy('position').execute()).map((r) => r.chunk_id);
    const [first, exercise, last] = await Promise.all(lessonIds.map(passagesOf));
    expect(first!.length).toBeGreaterThan(0);
    expect(exercise).toEqual(first);
    expect(last!.length).toBeGreaterThan(0);
    panel = await notebookCoursesService.getCoursePanel(ctx(), user, notebookId);
    expect(panel.courses).toEqual([expect.objectContaining({ id: pathId, status: 'draft', lessonCount: 3 })]);
    expect(panel.job).toBeNull();
    // Learners can read their own passages, and only theirs.
    const { asUser } = await import('@lumen/db');
    expect(await asUser(db, other, (tx) => tx.selectFrom('lesson_passages').select('chunk_id').where('path_id', '=', pathId).execute())).toEqual([]);

    // Accepted as usual, its first lesson is written from its passages with citations; the altered citation is dropped.
    await curriculumService.acceptPath(ctx(), user, pathId);
    await lessonsService.requestLesson(ctx(), user, lessonIds[0]!);
    await drain('lesson.generate');
    expect(cited).toHaveLength(1);
    expect(cited[0]!.results).toHaveLength(first!.length);
    expect(cited[0]!.system).toContain('Beyond your sources:');
    expect(cited[0]!.question).toContain('What osmosis does');
    const lesson = await lessonsService.getLesson(ctx(), user, lessonIds[0]!);
    expect(lesson.notebook).toEqual({ id: notebookId, title: 'Reading list' });
    expect(lesson.content?.markdown).toContain('[[1]]');
    expect(lesson.citations).toHaveLength(1);
    const c = lesson.citations[0]!;
    const source = await db.selectFrom('source_texts').select('text').where('source_id', '=', c.sourceId!).executeTakeFirstOrThrow();
    expect(source.text.slice(c.at, c.at + c.len).replace(/\s+/g, ' ').trim()).toBe(c.quote.replace(/\s+/g, ' ').trim());
    const version = await db.selectFrom('lesson_versions').select(['prompt_id']).where('id', '=', lesson.content!.versionId).executeTakeFirstOrThrow();
    expect(version.prompt_id).toBe('source_lesson');

    // Removing the osmosis notes keeps the citation's quote without its link, and drops those passages.
    const osmosisId = panel.sources.find((s) => s.title === 'Osmosis notes')!.id;
    await researchService.removeSource(ctx(), user, osmosisId);
    const after = await lessonsService.getLesson(ctx(), user, lessonIds[0]!);
    expect(after.citations[0]).toMatchObject({ sourceId: null, quote: c.quote });
    expect(await passagesOf(lessonIds[1]!)).toEqual([]);
    // A lesson with no passages left is written like any other lesson.
    await lessonsService.requestLesson(ctx(), user, lessonIds[1]!);
    await drain('lesson.generate');
    expect(plain).toHaveLength(1);
    expect((await lessonsService.getLesson(ctx(), user, lessonIds[1]!)).citations).toEqual([]);

    // The export carries the citations and passages; deleting the notebook keeps the course.
    const exported = await userExport.collectUserData(db, user);
    const versions = exported.lesson_versions as { lesson_id: string; citations: unknown[] }[];
    expect(versions.find((v) => v.lesson_id === lessonIds[0])!.citations).toHaveLength(1);
    expect((exported.lesson_passages as unknown[]).length).toBeGreaterThan(0);
    await researchService.deleteNotebook(ctx(), user, notebookId);
    const kept = await lessonsService.getLesson(ctx(), user, lessonIds[0]!);
    expect(kept.notebook).toBeNull();
    expect(kept.citations).toHaveLength(1);
  });

  it('gives up with a plain message when the design stays inconsistent', async () => {
    const user = await newUser();
    const notebookId = await notebook(user);
    const broken = (observer: AiObserver): TextModel => ({
      ...factory(observer),
      async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>) {
        const rec = record(req);
        await observer(rec);
        return { data: { ...courseFor(req as unknown as StructuredRequest<z.ZodType>, true), modules: [] } as z.infer<S>, record: rec };
      },
    });
    const panel = await notebookCoursesService.getCoursePanel(ctx(), user, notebookId);
    const { jobId } = await notebookCoursesService.requestCourse(ctx(), user, notebookId, { sourceIds: panel.defaultSourceIds, currentLevel: 0, targetLevel: 2 });
    for (let i = 0; i < 5; i++) await runNextJob(ctx({ createTextModel: broken }), { workerId: `t-${randomUUID()}`, handlers: JOB_HANDLERS, retryBaseMs: 1 });
    const job = await curriculumService.getGeneration(ctx(), user, jobId);
    expect(job).toMatchObject({ status: 'failed', error_message: 'We couldn’t build a consistent course from these sources. Try a narrower focus or different sources.' });
    expect((await notebookCoursesService.getCoursePanel(ctx(), user, notebookId)).job).toMatchObject({ id: jobId, status: 'failed' });
    expect(await db.selectFrom('learning_paths').select('id').where('owner_id', '=', user).execute()).toEqual([]);
  });
});
