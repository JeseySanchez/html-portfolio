import { sql } from 'kysely';
import type { Executor } from '../client';
import type { LessonAdjustment } from '../schema';
import type { CitationInput } from './research';

// ---------------------------------------------------------------------------
// Versions. Written by the worker (asSystem); read by owners through RLS.
// ---------------------------------------------------------------------------

const VERSION_COLUMNS = ['id', 'lesson_id', 'version', 'status', 'content_md', 'adjustment', 'model', 'prompt_id', 'created_at', 'completed_at'] as const;

export async function getVersion(db: Executor, versionId: string) {
  return db.selectFrom('lesson_versions').select(VERSION_COLUMNS).where('id', '=', versionId).executeTakeFirst();
}

export async function latestVersion(db: Executor, lessonId: string) {
  return db.selectFrom('lesson_versions').select(VERSION_COLUMNS).where('lesson_id', '=', lessonId).orderBy('version', 'desc').limit(1).executeTakeFirst();
}

export async function versionForJob(db: Executor, jobId: string) {
  return db.selectFrom('lesson_versions').select(VERSION_COLUMNS).where('generation_job_id', '=', jobId).executeTakeFirst();
}

export interface StartVersionInput {
  lessonId: string;
  pathId: string;
  jobId: string;
  adjustment: LessonAdjustment | null;
  promptId: string;
  promptVersion: number;
}

/**
 * Creates the version a job writes into, or resets it when the job is retried (one version per job).
 * The lesson row is locked so two jobs for the same lesson never pick the same version number.
 */
export async function startVersion(db: Executor, input: StartVersionInput): Promise<string> {
  await db.selectFrom('lessons').select('id').where('id', '=', input.lessonId).forUpdate().executeTakeFirst();
  const existing = await db.selectFrom('lesson_versions').select(['id', 'status']).where('generation_job_id', '=', input.jobId).executeTakeFirst();
  if (existing) {
    await db.updateTable('lesson_versions').set({ status: 'generating', content_md: '', completed_at: null }).where('id', '=', existing.id).execute();
    return existing.id;
  }
  const max = await db
    .selectFrom('lesson_versions')
    .select((eb) => eb.fn.max('version').as('v'))
    .where('lesson_id', '=', input.lessonId)
    .executeTakeFirst();
  const row = await db
    .insertInto('lesson_versions')
    .values({
      lesson_id: input.lessonId,
      path_id: input.pathId,
      version: Number(max?.v ?? 0) + 1,
      status: 'generating',
      adjustment: input.adjustment,
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
      generation_job_id: input.jobId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Replaces the partial text of a version that is still being written. */
export async function writePartial(db: Executor, versionId: string, content: string) {
  await db.updateTable('lesson_versions').set({ content_md: content }).where('id', '=', versionId).where('status', '=', 'generating').execute();
}

/** Marks the version ready and makes it the lesson's current version. */
export async function finishVersion(db: Executor, versionId: string, content: string, model: string, citations: CitationInput[] = []) {
  const row = await db
    .updateTable('lesson_versions')
    .set({ status: 'ready', content_md: content, model, completed_at: sql`now()` })
    .where('id', '=', versionId)
    .where('status', '=', 'generating')
    .returning(['lesson_id', 'path_id'])
    .executeTakeFirst();
  if (!row) return false;
  if (citations.length > 0) {
    // A source removed while the lesson was written: keep the citation as text, without links.
    const live = new Set((await db.selectFrom('document_chunks').select('id').where('id', 'in', citations.map((c) => c.chunkId)).execute()).map((r) => r.id));
    await db
      .insertInto('lesson_citations')
      .values(
        citations.map((c) => ({
          version_id: versionId,
          path_id: row.path_id,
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
  await db.updateTable('lessons').set({ current_version_id: versionId }).where('id', '=', row.lesson_id).execute();
  return true;
}

/** The checked citations of a lesson version written from sources, in order. */
export async function listVersionCitations(db: Executor, versionId: string) {
  return db
    .selectFrom('lesson_citations')
    .select(['ordinal', 'source_id', 'chunk_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
    .where('version_id', '=', versionId)
    .orderBy('ordinal')
    .execute();
}

/** The notebook passages a lesson of a course from sources is written from, in the order assigned. */
export async function lessonPassages(db: Executor, lessonId: string) {
  return db
    .selectFrom('lesson_passages')
    .innerJoin('document_chunks', 'document_chunks.id', 'lesson_passages.chunk_id')
    .select(['lesson_passages.chunk_id', 'document_chunks.source_id', 'lesson_passages.position'])
    .where('lesson_passages.lesson_id', '=', lessonId)
    .orderBy('lesson_passages.position')
    .execute();
}

/** How many passages each lesson of a path has (lessons with none are absent). */
export async function passageCounts(db: Executor, pathId: string) {
  const rows = await db
    .selectFrom('lesson_passages')
    .select(['lesson_id', (eb) => eb.fn.countAll<number>().as('n')])
    .where('path_id', '=', pathId)
    .groupBy('lesson_id')
    .execute();
  return new Map(rows.map((r) => [r.lesson_id, Number(r.n)]));
}

export async function failVersion(db: Executor, versionId: string) {
  await db.updateTable('lesson_versions').set({ status: 'failed', completed_at: sql`now()` }).where('id', '=', versionId).where('status', '=', 'generating').execute();
}

export async function countVersions(db: Executor, lessonId: string) {
  const row = await db.selectFrom('lesson_versions').select((eb) => eb.fn.countAll<number>().as('n')).where('lesson_id', '=', lessonId).executeTakeFirst();
  return Number(row?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Progress. Written as the learner (asUser), so RLS applies.
// ---------------------------------------------------------------------------

const PROGRESS_COLUMNS = ['lesson_id', 'status', 'last_position', 'time_spent_sec', 'started_at', 'completed_at', 'updated_at'] as const;

export async function getProgress(db: Executor, userId: string, lessonId: string) {
  return db.selectFrom('lesson_progress').select(PROGRESS_COLUMNS).where('user_id', '=', userId).where('lesson_id', '=', lessonId).executeTakeFirst();
}

export async function listPathProgress(db: Executor, userId: string, pathId: string) {
  return db.selectFrom('lesson_progress').select(PROGRESS_COLUMNS).where('user_id', '=', userId).where('path_id', '=', pathId).execute();
}

/** Progress for every path the user has, keyed by path (for lists and Home). */
export async function progressCounts(db: Executor, userId: string) {
  const rows = await db
    .selectFrom('lesson_progress')
    .select(['path_id', (eb) => eb.fn.countAll<number>().filterWhere('status', '=', 'completed').as('completed')])
    .where('user_id', '=', userId)
    .groupBy('path_id')
    .execute();
  return rows.map((r) => ({ path_id: r.path_id, completed: Number(r.completed) }));
}

export interface ActivityInput {
  userId: string;
  lessonId: string;
  pathId: string;
  addSeconds: number;
  position: number | null;
}

/** Records reading activity: creates the row on first open, adds time, remembers the furthest position. */
export async function recordActivity(db: Executor, input: ActivityInput) {
  await db
    .insertInto('lesson_progress')
    .values({
      user_id: input.userId,
      lesson_id: input.lessonId,
      path_id: input.pathId,
      time_spent_sec: input.addSeconds,
      last_position: input.position ?? 0,
    })
    .onConflict((oc) =>
      oc.columns(['user_id', 'lesson_id']).doUpdateSet({
        time_spent_sec: sql`least(86400, lesson_progress.time_spent_sec + ${input.addSeconds})`,
        last_position: input.position === null ? sql`lesson_progress.last_position` : sql`${input.position}::numeric`,
      }),
    )
    .execute();
}

export async function setCompleted(db: Executor, input: { userId: string; lessonId: string; pathId: string; completed: boolean }) {
  const status = input.completed ? ('completed' as const) : ('in_progress' as const);
  await db
    .insertInto('lesson_progress')
    .values({
      user_id: input.userId,
      lesson_id: input.lessonId,
      path_id: input.pathId,
      status,
      completed_at: input.completed ? sql<Date>`now()` : null,
    })
    .onConflict((oc) =>
      oc.columns(['user_id', 'lesson_id']).doUpdateSet({
        status,
        completed_at: input.completed ? sql<Date>`coalesce(lesson_progress.completed_at, now())` : null,
      }),
    )
    .execute();
}

/** The lesson the learner was most recently partway through, on a path they're following. */
export async function latestInProgress(db: Executor, userId: string) {
  return db
    .selectFrom('lesson_progress as p')
    .innerJoin('lessons as l', 'l.id', 'p.lesson_id')
    .innerJoin('learning_paths as lp', 'lp.id', 'p.path_id')
    .select(['p.lesson_id', 'p.path_id', 'p.last_position', 'p.updated_at', 'l.title as lesson_title', 'l.est_minutes', 'lp.title as path_title'])
    .where('p.user_id', '=', userId)
    .where('p.status', '=', 'in_progress')
    .where('p.last_position', '>', 0.05)
    .where('lp.status', '=', 'active')
    .orderBy('p.updated_at', 'desc')
    .limit(1)
    .executeTakeFirst();
}
