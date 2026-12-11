import { sql } from 'kysely';
import type { Executor } from '../client';
import type { StudyMaterialKind } from '../schema';
import type { CitationInput } from './research';

// Study materials made from a notebook's sources (R4a, D-037). Reads run as the learner (RLS);
// creation and the generated text are written by the system, edits by the learner.

const LIST_COLUMNS = [
  'study_materials.id',
  'study_materials.notebook_id',
  'study_materials.kind',
  'study_materials.title',
  'study_materials.focus',
  'study_materials.status',
  'study_materials.source_ids',
  'study_materials.edited',
  'study_materials.created_at',
  'study_materials.updated_at',
] as const;

export async function listMaterials(db: Executor, notebookId: string) {
  return db.selectFrom('study_materials').select(LIST_COLUMNS).where('notebook_id', '=', notebookId).orderBy('created_at', 'desc').orderBy('id').execute();
}

export async function countMaterials(db: Executor, notebookId: string) {
  const row = await db.selectFrom('study_materials').select((eb) => eb.fn.countAll<string>().as('n')).where('notebook_id', '=', notebookId).executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function getMaterial(db: Executor, userId: string, materialId: string) {
  return db
    .selectFrom('study_materials')
    .select([...LIST_COLUMNS, 'study_materials.content', 'study_materials.dropped_citations', 'study_materials.input_chars', 'study_materials.model', 'study_materials.user_id'])
    .where('user_id', '=', userId)
    .where('id', '=', materialId)
    .executeTakeFirst();
}

export async function listMaterialCitations(db: Executor, materialId: string) {
  return db
    .selectFrom('study_material_citations')
    .select(['ordinal', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
    .where('material_id', '=', materialId)
    .orderBy('ordinal')
    .execute();
}

export async function createMaterial(
  db: Executor,
  input: { notebookId: string; userId: string; kind: StudyMaterialKind; title: string; focus: string | null; sourceIds: string[]; inputChars: number; promptId: string; promptVersion: number },
) {
  return db
    .insertInto('study_materials')
    .values({
      notebook_id: input.notebookId,
      user_id: input.userId,
      kind: input.kind,
      title: input.title,
      focus: input.focus,
      source_ids: input.sourceIds,
      input_chars: input.inputChars,
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
    })
    .returning(['id'])
    .executeTakeFirstOrThrow();
}

/**
 * The text of the chosen sources as contiguous, non-overlapping segments in reading order. Chunks
 * overlap by design (R1), so each chunk is cut where the next one starts; together the segments
 * are the source text, each still tied to its chunk, page and section.
 */
export async function sourceSegments(db: Executor, sourceIds: string[]) {
  if (sourceIds.length === 0) return [];
  const { rows } = await sql<{
    chunk_id: string;
    source_id: string;
    source_title: string;
    page_start: number | null;
    page_end: number | null;
    heading_path: string[];
    char_start: number;
    text: string;
  }>`
    select c.id as chunk_id, c.source_id, s.title as source_title, c.page_start, c.page_end, c.heading_path, c.char_start,
           case when lead(c.char_start) over w is not null and lead(c.char_start) over w < c.char_end
                then left(c.text, lead(c.char_start) over w - c.char_start)
                else c.text end as text
    from public.document_chunks c
    join public.sources s on s.id = c.source_id
    where c.source_id = any(${sourceIds}::uuid[]) and s.status = 'ready'
    window w as (partition by c.source_id order by c.ordinal)
    order by array_position(${sourceIds}::uuid[], c.source_id), c.ordinal`.execute(db);
  return rows.filter((r) => r.text.length > 0);
}

/** Characters of text in each ready source (what reading it whole would send). */
export async function sourceTextLengths(db: Executor, notebookId: string) {
  const rows = await db
    .selectFrom('source_texts')
    .innerJoin('sources', 'sources.id', 'source_texts.source_id')
    .select(['source_texts.source_id', sql<number>`char_length(source_texts.text)`.as('chars')])
    .where('sources.notebook_id', '=', notebookId)
    .where('sources.status', '=', 'ready')
    .execute();
  return new Map(rows.map((r) => [r.source_id, Number(r.chars)]));
}

/** Clears any text left by an earlier attempt, before the job writes again. */
export async function resetMaterial(db: Executor, materialId: string) {
  await db.deleteFrom('study_material_citations').where('material_id', '=', materialId).execute();
  await db.updateTable('study_materials').set({ content: '', updated_at: new Date() }).where('id', '=', materialId).where('status', '=', 'pending').execute();
}

export async function writePartialMaterial(db: Executor, materialId: string, content: string) {
  await db.updateTable('study_materials').set({ content: content.slice(0, 200_000) }).where('id', '=', materialId).where('status', '=', 'pending').execute();
}

/** Stores the finished text and its checked citations. False if the material is gone or already done. */
export async function finishMaterial(
  db: Executor,
  materialId: string,
  userId: string,
  input: { content: string; model: string | null; inputTokens: number | null; outputTokens: number | null; droppedCitations: number; citations: CitationInput[] },
) {
  const row = await db
    .updateTable('study_materials')
    .set({
      content: input.content,
      status: 'ready',
      model: input.model,
      input_tokens: input.inputTokens,
      output_tokens: input.outputTokens,
      dropped_citations: input.droppedCitations,
      updated_at: new Date(),
    })
    .where('id', '=', materialId)
    .where('status', '=', 'pending')
    .returning('id')
    .executeTakeFirst();
  if (!row) return false;
  await db.deleteFrom('study_material_citations').where('material_id', '=', materialId).execute();
  if (input.citations.length > 0) {
    // A source removed while the material was written: keep the citation as text, without links.
    const live = new Set(
      (await db.selectFrom('document_chunks').select('id').where('id', 'in', input.citations.map((c) => c.chunkId)).execute()).map((r) => r.id),
    );
    await db
      .insertInto('study_material_citations')
      .values(
        input.citations.map((c) => ({
          material_id: materialId,
          user_id: userId,
          ordinal: c.ordinal,
          source_id: live.has(c.chunkId) ? c.sourceId : null,
          chunk_id: live.has(c.chunkId) ? c.chunkId : null,
          source_title: c.sourceTitle.slice(0, 300),
          page_start: c.pageStart,
          page_end: c.pageEnd,
          char_start: c.charStart,
          char_end: c.charEnd,
          quote: c.quote.slice(0, 4000),
        })),
      )
      .execute();
  }
  return true;
}

/** The learner's edit (runs as the learner; RLS allows it only on finished materials). */
export async function updateMaterial(db: Executor, materialId: string, input: { title: string; content: string; edited: boolean }) {
  const row = await db
    .updateTable('study_materials')
    .set({ title: input.title, content: input.content, edited: input.edited, updated_at: new Date() })
    .where('id', '=', materialId)
    .returning('id')
    .executeTakeFirst();
  return Boolean(row);
}

export async function deleteMaterial(db: Executor, materialId: string) {
  const row = await db.deleteFrom('study_materials').where('id', '=', materialId).returning('id').executeTakeFirst();
  return Boolean(row);
}
