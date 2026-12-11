import { AiError, buildStudyMaterialRequest, studyMaterialPrompt, type AiObserver, type AiRequestRecord, type CitableResult } from '@lumen/ai';
import { asSystem, asUser, jobs, research, studyMaterials } from '@lumen/db';
import { z } from 'zod';
import { assembleAnswer, citableBlocks, passageTitle, type SentPassage } from '../domain/research-answers';
import { countWords, writingProgress } from '../domain/lessons';
import { MATERIALS, STUDY_KIND_VALUES, defaultMaterialTitle, defaultSelection, readingEstimate, studyKindLabel, type StudyKindOption } from '../domain/study-materials';
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, ledgerObserver } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid } from './lessons';
import type { CitationView } from './research-answers';

/**
 * Study materials made from a notebook's sources (R4a, D-037). A material reads the chosen sources
 * whole (up to MATERIALS.inputCharsCap), is written by a background job with citations enabled, and
 * keeps only citations that point at text that was sent. The learner can then rename and edit it.
 */

export const MATERIAL_JOB = 'material.generate';
const NOTEBOOK_NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
const NOT_FOUND = 'This study material doesn’t exist or isn’t yours.';
const PARTIAL_WRITE_MS = 1500;
/** Rough length of a finished material, for the progress bar. */
const TARGET_WORDS: Record<StudyKindOption, number> = {
  summary: 800,
  study_guide: 1400,
  glossary: 700,
  outline: 500,
  comparison: 500,
  revision_sheet: 450,
  discussion: 450,
  mind_map: 250,
};

const requestSchema = z.object({
  kind: z.enum(STUDY_KIND_VALUES, 'Choose what to make.'),
  sourceIds: z.array(z.uuid()).min(1, 'Choose at least one source.').max(50),
  focus: z
    .string()
    .transform((v) => v.replace(/\s+/g, ' ').trim())
    .pipe(z.string().max(MATERIALS.focusMaxChars, `Keep the focus under ${MATERIALS.focusMaxChars} characters.`))
    .nullish()
    .transform((v) => v || null),
});

const editSchema = z.object({
  title: z
    .string()
    .transform((v) => v.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1, 'Give it a title.').max(MATERIALS.titleMaxChars, `Keep the title under ${MATERIALS.titleMaxChars} characters.`)),
  content: z
    .string()
    .transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .pipe(z.string().min(1, 'The material can’t be empty.').max(MATERIALS.contentMaxChars, 'This is too long to save.')),
});

const jobPayloadSchema = z.object({ materialId: z.uuid() });

function available(ctx: ServiceContext) {
  if (!ctx.createTextModel) return false;
  return typeof ctx.createTextModel(() => {}).streamCited === 'function';
}

type JobRow = Awaited<ReturnType<typeof jobs.latestJobForTarget>>;

export type MaterialLive =
  | { state: 'ready' }
  | { state: 'queued' }
  | { state: 'writing'; progress: number; stage: string | null; content: string }
  | { state: 'failed'; message: string };

function liveState(status: 'pending' | 'ready', content: string, job: JobRow): MaterialLive {
  if (status === 'ready') return { state: 'ready' };
  if (!job || job.status === 'failed' || job.status === 'cancelled') {
    return { state: 'failed', message: job?.error_message ?? 'This material couldn’t be made. Try again.' };
  }
  if (job.status === 'running') return { state: 'writing', progress: job.progress, stage: job.stage, content };
  if (job.status === 'succeeded') return { state: 'writing', progress: 99, stage: 'Checking citations', content };
  return { state: 'queued' };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface MaterialRowView {
  id: string;
  kind: StudyKindOption;
  kindLabel: string;
  title: string;
  state: MaterialLive['state'];
  sourceCount: number;
  edited: boolean;
  createdAt: string;
}

export interface MaterialSourceOption {
  id: string;
  title: string;
  chars: number;
  pages: number;
}

/** The study materials section of a notebook: what exists, and what a new one could read. */
export async function getMaterialsPanel(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  return asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const [rows, sources, lengths] = await Promise.all([
      studyMaterials.listMaterials(tx, notebookId),
      research.listSources(tx, userId, notebookId),
      studyMaterials.sourceTextLengths(tx, notebookId),
    ]);
    const materials: MaterialRowView[] = [];
    for (const r of rows) {
      const job = r.status === 'pending' ? await jobs.latestJobForTarget(tx, userId, MATERIAL_JOB, r.id) : undefined;
      materials.push({
        id: r.id,
        kind: r.kind,
        kindLabel: studyKindLabel(r.kind),
        title: r.title,
        state: liveState(r.status, '', job).state,
        sourceCount: r.source_ids.length,
        edited: r.edited,
        createdAt: r.created_at.toISOString(),
      });
    }
    const options: MaterialSourceOption[] = sources
      .filter((s) => s.status === 'ready' && lengths.has(s.id))
      .map((s) => {
        const chars = lengths.get(s.id)!;
        return { id: s.id, title: s.title, chars, pages: Math.max(1, Math.round(chars / MATERIALS.charsPerPage)) };
      });
    return {
      notebook: { id: notebook.id, title: notebook.title },
      available: available(ctx),
      materials,
      sources: options,
      defaultSourceIds: defaultSelection(options),
      room: MATERIALS.maxPerNotebook - rows.length,
      cap: { chars: MATERIALS.inputCharsCap, pages: Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage) },
    };
  });
}
export type MaterialsPanelView = Awaited<ReturnType<typeof getMaterialsPanel>>;

/** One material with its citations and, while it is being written, its live state. */
export async function getMaterial(ctx: ServiceContext, userId: string, materialId: string) {
  assertUuid(materialId);
  return asUser(ctx.db, userId, async (tx) => {
    const m = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!m) throw new ServiceError('not_found', NOT_FOUND);
    const [notebook, citations, job] = await Promise.all([
      research.getNotebook(tx, userId, m.notebook_id),
      m.status === 'ready' ? studyMaterials.listMaterialCitations(tx, materialId) : Promise.resolve([]),
      m.status === 'pending' ? jobs.latestJobForTarget(tx, userId, MATERIAL_JOB, materialId) : Promise.resolve(undefined),
    ]);
    const sources = await research.listSources(tx, userId, m.notebook_id);
    const used = m.source_ids.map((id) => sources.find((s) => s.id === id)).filter((s) => s !== undefined);
    return {
      notebook: { id: m.notebook_id, title: notebook?.title ?? 'Notebook' },
      material: {
        id: m.id,
        kind: m.kind,
        kindLabel: studyKindLabel(m.kind),
        title: m.title,
        focus: m.focus,
        content: m.content,
        edited: m.edited,
        dropped: m.dropped_citations ?? 0,
        createdAt: m.created_at.toISOString(),
        updatedAt: m.updated_at.toISOString(),
        sources: used.map((s) => ({ id: s.id, title: s.title })),
        removedSources: m.source_ids.length - used.length,
      },
      citations: citations.map(
        (c): CitationView => ({ ordinal: c.ordinal, sourceId: c.source_id, sourceTitle: c.source_title, pageStart: c.page_start, pageEnd: c.page_end, at: c.char_start, len: c.char_end - c.char_start, quote: c.quote }),
      ),
      live: liveState(m.status, m.content, job),
    };
  });
}
export type MaterialView = Awaited<ReturnType<typeof getMaterial>>;

/** Live state for the polling endpoint. */
export async function getMaterialLive(ctx: ServiceContext, userId: string, materialId: string): Promise<MaterialLive> {
  assertUuid(materialId);
  return asUser(ctx.db, userId, async (tx) => {
    const m = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!m) throw new ServiceError('not_found', NOT_FOUND);
    const job = m.status === 'pending' ? await jobs.latestJobForTarget(tx, userId, MATERIAL_JOB, materialId) : undefined;
    return liveState(m.status, m.content, job);
  });
}

// ---------------------------------------------------------------------------
// Making, retrying, editing and deleting
// ---------------------------------------------------------------------------

/** Validates the request, creates the material and queues the job that writes it. */
export async function requestMaterial(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;
  const sourceIds = [...new Set(input.sourceIds)];

  const plan = await asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOTEBOOK_NOT_FOUND);
    const [sources, lengths] = await Promise.all([research.listSources(tx, userId, notebookId), studyMaterials.sourceTextLengths(tx, notebookId)]);
    const chosen = sourceIds.map((id) => sources.find((s) => s.id === id));
    if (chosen.some((s) => !s || s.status !== 'ready' || !lengths.has(s.id))) {
      throw new ServiceError('validation', 'Choose sources from this notebook that have finished processing.', { sourceIds: ['Choose sources from this notebook that have finished processing.'] });
    }
    const estimate = readingEstimate(chosen.map((s) => ({ id: s!.id, chars: lengths.get(s!.id)! })));
    if (!estimate.fits) {
      const msg = `These sources are about ${estimate.pages} pages; one material can read about ${Math.round(MATERIALS.inputCharsCap / MATERIALS.charsPerPage)}. Choose fewer.`;
      throw new ServiceError('validation', msg, { sourceIds: [msg] });
    }
    return { notebookTitle: notebook.title, titles: chosen.map((s) => s!.title), chars: estimate.chars };
  });
  if (!available(ctx)) throw new ServiceError('ai_unavailable', 'Making study materials isn’t available right now.');
  await assertAiAllowed(ctx, userId, 'study_material', 'You’ve made a lot of study materials today. Try again tomorrow.');

  return asSystem(ctx.db, async (tx) => {
    await research.lockNotebook(tx, notebookId);
    if ((await studyMaterials.countMaterials(tx, notebookId)) >= MATERIALS.maxPerNotebook) {
      throw new ServiceError('conflict', `This notebook has ${MATERIALS.maxPerNotebook} study materials, the most it can hold. Delete one to make another.`);
    }
    const { id } = await studyMaterials.createMaterial(tx, {
      notebookId,
      userId,
      kind: input.kind,
      title: defaultMaterialTitle(input.kind, plan.notebookTitle, plan.titles),
      focus: input.focus,
      sourceIds,
      inputChars: plan.chars,
      promptId: studyMaterialPrompt.id,
      promptVersion: studyMaterialPrompt.version,
    });
    await jobs.enqueueJob(tx, { userId, kind: MATERIAL_JOB, payload: { materialId: id }, maxAttempts: 2, targetId: id });
    return { id };
  });
}

/** Queues another attempt for a material whose job failed. */
export async function retryMaterial(ctx: ServiceContext, userId: string, materialId: string) {
  assertUuid(materialId);
  const m = await asUser(ctx.db, userId, async (tx) => {
    const row = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!row) throw new ServiceError('not_found', NOT_FOUND);
    const job = await jobs.latestJobForTarget(tx, userId, MATERIAL_JOB, materialId);
    return { row, state: liveState(row.status, '', job).state };
  });
  if (m.state !== 'failed') throw new ServiceError('conflict', m.state === 'ready' ? 'This material is already finished.' : 'This material is still being made.');
  if (!available(ctx)) throw new ServiceError('ai_unavailable', 'Making study materials isn’t available right now.');
  await assertAiAllowed(ctx, userId, 'study_material', 'You’ve made a lot of study materials today. Try again tomorrow.');
  await asSystem(ctx.db, (tx) => jobs.enqueueJob(tx, { userId, kind: MATERIAL_JOB, payload: { materialId }, maxAttempts: 2, targetId: materialId }));
}

/** Saves the learner's title and text. Citation markers they keep still link; removed ones disappear. */
export async function updateMaterial(ctx: ServiceContext, userId: string, materialId: string, raw: unknown) {
  assertUuid(materialId);
  const parsed = editSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;
  await asUser(ctx.db, userId, async (tx) => {
    const m = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!m) throw new ServiceError('not_found', NOT_FOUND);
    if (m.status !== 'ready') throw new ServiceError('conflict', 'This material can be edited once it is finished.');
    await studyMaterials.updateMaterial(tx, materialId, { title: input.title, content: input.content, edited: m.edited || input.content !== m.content });
  });
}

export async function deleteMaterial(ctx: ServiceContext, userId: string, materialId: string) {
  assertUuid(materialId);
  const notebookId = await asUser(ctx.db, userId, async (tx) => {
    const m = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!m) throw new ServiceError('not_found', NOT_FOUND);
    await studyMaterials.deleteMaterial(tx, materialId);
    return m.notebook_id;
  });
  return { notebookId };
}

// ---------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------

/** Worker handler: reads the chosen sources whole and writes the material with checked citations. */
export const generateMaterialJob: JobHandler = async ({ ctx, job, progress }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id) throw new JobError('This request is invalid.', false, 'bad material job payload');
  const userId = job.user_id;
  const { materialId } = parsed.data;

  const loaded = await asSystem(ctx.db, async (tx) => {
    const m = await studyMaterials.getMaterial(tx, userId, materialId);
    if (!m) throw new JobError('This study material was deleted.', false);
    if (m.status === 'ready') return null;
    const notebook = await research.getNotebook(tx, userId, m.notebook_id);
    const segments = await studyMaterials.sourceSegments(tx, m.source_ids);
    return { m, notebookTitle: notebook?.title ?? '', segments };
  });
  if (!loaded) return { materialId, skipped: 'already ready' };
  const { m, segments } = loaded;
  if (segments.length === 0) throw new JobError('None of the chosen sources is available any more.', false);
  const chars = segments.reduce((sum, s) => sum + s.text.length, 0);
  if (chars > MATERIALS.inputCharsCap * 1.05) throw new JobError('These sources have grown too long for one material. Make it from fewer sources.', false, `input ${chars} chars`);
  if (!ctx.createTextModel) throw new JobError('Study materials can’t be made right now.', true, 'AI not configured');
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });

  await asSystem(ctx.db, (tx) => studyMaterials.resetMaterial(tx, materialId));
  await progress(5, 'Reading your sources');

  const sent: SentPassage[] = segments.map((s) => ({
    chunkId: s.chunk_id,
    sourceId: s.source_id,
    sourceTitle: s.source_title,
    pageStart: s.page_start,
    pageEnd: s.page_end,
    charStart: s.char_start,
    blocks: citableBlocks(s.text),
  }));
  const results: CitableResult[] = segments.map((s, i) => ({
    source: `chunk:${s.chunk_id}`,
    title: passageTitle({ sourceTitle: s.source_title, pageStart: s.page_start, pageEnd: s.page_end, headingPath: s.heading_path }),
    blocks: sent[i]!.blocks.map((b) => b.text),
  }));
  const titles = [...new Set(segments.map((s) => s.source_title))];
  const request = buildStudyMaterialRequest({ notebookTitle: loaded.notebookTitle, kind: m.kind, focus: m.focus, sourceTitles: titles });

  let record: AiRequestRecord | null = null;
  const ledger = ledgerObserver(ctx, userId);
  const observer: AiObserver = async (r) => {
    record = r;
    await ledger(r);
  };
  const model = ctx.createTextModel(observer);
  if (!model.streamCited) throw new JobError('Study materials can’t be made right now.', true, 'no cited streaming');

  let text = '';
  let lastWrite = Date.now();
  const target = TARGET_WORDS[m.kind];
  for await (const event of model.streamCited({
    feature: studyMaterialPrompt.feature,
    promptId: studyMaterialPrompt.id,
    promptVersion: studyMaterialPrompt.version,
    system: request.system,
    history: [],
    results,
    question: request.question,
  })) {
    if (event.type === 'text') {
      text += event.text;
      if (Date.now() - lastWrite >= PARTIAL_WRITE_MS) {
        lastWrite = Date.now();
        await asSystem(ctx.db, (tx) => studyMaterials.writePartialMaterial(tx, materialId, text));
        await progress(writingProgress(countWords(text), target), 'Writing');
      }
      continue;
    }
    const answer = assembleAnswer(event.blocks, sent);
    const content = answer.content.replace(/^\s*#\s+[^\n]*\n+/, '').trim().slice(0, MATERIALS.contentMaxChars);
    if (countWords(content) < 20) throw new JobError('The material came back nearly empty. Try again.', true, `short material: ${countWords(content)} words`);
    const r = record as AiRequestRecord | null;
    await asSystem(ctx.db, (tx) =>
      studyMaterials.finishMaterial(tx, materialId, userId, {
        content,
        model: r?.model ?? null,
        inputTokens: r ? r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens : null,
        outputTokens: r?.usage.outputTokens ?? null,
        droppedCitations: answer.dropped,
        citations: answer.citations,
      }),
    );
    return { materialId, citations: answer.citations.length, dropped: answer.dropped };
  }
  throw new AiError('truncated', 'stream ended without a final message', true);
};
