import { sql } from 'kysely';
import type { Executor } from '../client';
import type { BloomLevel, LessonKind, PathStatus } from '../schema';

// ---------------------------------------------------------------------------
// Concept graph (service-only writes)
// ---------------------------------------------------------------------------

export interface ConceptInput {
  slug: string;
  name: string;
  summary: string | null;
  difficulty: number;
}

/**
 * Inserts concepts that do not exist yet for this subject and returns slug → id for all of them.
 * Existing concepts keep their name and summary: the first definition wins, so one learner's
 * generation cannot rewrite what other learners see.
 */
export async function upsertConcepts(db: Executor, subjectId: string | null, concepts: ConceptInput[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  if (concepts.length === 0) return ids;
  await db
    .insertInto('concepts')
    .values(concepts.map((c) => ({ subject_id: subjectId, slug: c.slug, name: c.name, summary: c.summary, difficulty: c.difficulty })))
    .onConflict((oc) => oc.constraint('concepts_subject_slug_key').doNothing())
    .execute();
  const rows = await db
    .selectFrom('concepts')
    .select(['id', 'slug'])
    .where(subjectId === null ? sql<boolean>`subject_id is null` : sql<boolean>`subject_id = ${subjectId}`)
    .where(
      'slug',
      'in',
      concepts.map((c) => c.slug),
    )
    .execute();
  for (const r of rows) ids.set(r.slug, r.id);
  return ids;
}

/** Serialises concept-graph writers for one subject until the transaction ends. */
export async function lockConceptGraph(db: Executor, subjectId: string | null) {
  await sql`select pg_advisory_xact_lock(hashtext(${`concept-graph:${subjectId ?? 'none'}`}))`.execute(db);
}

/** All prerequisite edges between concepts of one subject (the graph a new path must stay acyclic with). */
export async function listSubjectPrerequisiteEdges(db: Executor, subjectId: string | null) {
  return db
    .selectFrom('concept_edges as e')
    .innerJoin('concepts as c', 'c.id', 'e.from_concept_id')
    .select(['e.from_concept_id', 'e.to_concept_id'])
    .where('e.kind', '=', 'prerequisite')
    .where(subjectId === null ? sql<boolean>`c.subject_id is null` : sql<boolean>`c.subject_id = ${subjectId}`)
    .execute();
}

export async function insertPrerequisiteEdges(db: Executor, edges: { from: string; to: string }[]) {
  if (edges.length === 0) return;
  await db
    .insertInto('concept_edges')
    .values(edges.map((e) => ({ from_concept_id: e.from, to_concept_id: e.to, kind: 'prerequisite' as const })))
    .onConflict((oc) => oc.columns(['from_concept_id', 'to_concept_id', 'kind']).doNothing())
    .execute();
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

export interface NewPathInput {
  ownerId: string;
  subjectId: string | null;
  goalId: string | null;
  title: string;
  description: string | null;
  levelFrom: number;
  levelTo: number;
  estimatedMinutes: number;
  generationJobId: string | null;
  promptId: string | null;
  promptVersion: number | null;
  model: string | null;
  prerequisiteConceptIds: string[];
  modules: {
    title: string;
    summary: string | null;
    milestone: boolean;
    lessons: {
      title: string;
      kind: LessonKind;
      estMinutes: number;
      objectives: { statement: string; bloomLevel: BloomLevel; conceptIds: string[] }[];
      /** A course from sources: the notebook passages (chunks) this lesson is written from, in order. */
      chunkIds?: string[];
    }[];
  }[];
  /** Set for a course made from a notebook's sources (R5). */
  notebookId?: string | null;
}

/** Inserts a complete path tree. Call inside a transaction. Returns the new path id. */
export async function insertPath(db: Executor, input: NewPathInput): Promise<string> {
  const path = await db
    .insertInto('learning_paths')
    .values({
      owner_id: input.ownerId,
      subject_id: input.subjectId,
      goal_id: input.goalId,
      title: input.title,
      description: input.description,
      level_from: input.levelFrom,
      level_to: input.levelTo,
      estimated_minutes: input.estimatedMinutes,
      origin: 'ai',
      generation_job_id: input.generationJobId,
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
      model: input.model,
      notebook_id: input.notebookId ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  if (input.prerequisiteConceptIds.length > 0) {
    await db
      .insertInto('path_prerequisites')
      .values(input.prerequisiteConceptIds.map((concept_id) => ({ path_id: path.id, concept_id })))
      .onConflict((oc) => oc.doNothing())
      .execute();
  }

  for (const [mi, m] of input.modules.entries()) {
    const mod = await db
      .insertInto('modules')
      .values({ path_id: path.id, position: mi, title: m.title, summary: m.summary, milestone: m.milestone })
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const [li, l] of m.lessons.entries()) {
      const lesson = await db
        .insertInto('lessons')
        .values({ module_id: mod.id, path_id: path.id, position: li, title: l.title, kind: l.kind, est_minutes: l.estMinutes })
        .returning('id')
        .executeTakeFirstOrThrow();
      for (const [oi, o] of l.objectives.entries()) {
        const obj = await db
          .insertInto('learning_objectives')
          .values({ lesson_id: lesson.id, path_id: path.id, position: oi, statement: o.statement, bloom_level: o.bloomLevel })
          .returning('id')
          .executeTakeFirstOrThrow();
        const conceptIds = [...new Set(o.conceptIds)];
        if (conceptIds.length > 0) {
          await db
            .insertInto('objective_concepts')
            .values(conceptIds.map((concept_id) => ({ objective_id: obj.id, concept_id })))
            .execute();
        }
      }
      const chunkIds = [...new Set(l.chunkIds ?? [])];
      if (chunkIds.length > 0) {
        await db
          .insertInto('lesson_passages')
          .values(chunkIds.map((chunk_id, i) => ({ lesson_id: lesson.id, path_id: path.id, chunk_id, position: i + 1 })))
          .execute();
      }
    }
  }
  return path.id;
}

/** Courses made from a notebook (R5), newest first, with their lesson count. */
export async function listNotebookPaths(db: Executor, userId: string, notebookId: string) {
  return db
    .selectFrom('learning_paths as p')
    .select([
      'p.id',
      'p.title',
      'p.status',
      'p.created_at',
      (eb) => eb.selectFrom('lessons').select((e) => e.fn.countAll<number>().as('n')).whereRef('lessons.path_id', '=', 'p.id').as('lesson_count'),
    ])
    .where('p.owner_id', '=', userId)
    .where('p.notebook_id', '=', notebookId)
    .where('p.status', 'in', ['draft', 'active'])
    .orderBy('p.created_at', 'desc')
    .execute();
}

export async function listPaths(db: Executor, userId: string, statuses: PathStatus[] = ['draft', 'active']) {
  return db
    .selectFrom('learning_paths as p')
    .leftJoin('subjects as s', 's.id', 'p.subject_id')
    .select([
      'p.id',
      'p.title',
      'p.description',
      'p.status',
      'p.level_from',
      'p.level_to',
      'p.estimated_minutes',
      'p.goal_id',
      'p.created_at',
      'p.updated_at',
      's.name as subject_name',
      's.slug as subject_slug',
      (eb) => eb.selectFrom('lessons as l').select(eb.fn.countAll<number>().as('n')).whereRef('l.path_id', '=', 'p.id').as('lesson_count'),
      (eb) => eb.selectFrom('modules as m').select(eb.fn.countAll<number>().as('n')).whereRef('m.path_id', '=', 'p.id').as('module_count'),
    ])
    .where('p.owner_id', '=', userId)
    .where('p.status', 'in', statuses)
    .orderBy('p.updated_at', 'desc')
    .execute();
}

/** A path with its full tree, as the owner (or anyone, for templates) can see it. RLS decides visibility. */
export async function getPathTree(db: Executor, pathId: string) {
  const path = await db
    .selectFrom('learning_paths as p')
    .leftJoin('subjects as s', 's.id', 'p.subject_id')
    .leftJoin('learning_goals as g', 'g.id', 'p.goal_id')
    .leftJoin('notebooks as n', 'n.id', 'p.notebook_id')
    .select([
      'p.id',
      'p.owner_id',
      'p.notebook_id',
      'n.title as notebook_title',
      'p.title',
      'p.description',
      'p.status',
      'p.level_from',
      'p.level_to',
      'p.estimated_minutes',
      'p.goal_id',
      'p.model',
      'p.prompt_id',
      'p.prompt_version',
      'p.accepted_at',
      'p.created_at',
      'p.subject_id',
      's.name as subject_name',
      's.slug as subject_slug',
      'g.title as goal_title',
    ])
    .where('p.id', '=', pathId)
    .executeTakeFirst();
  if (!path) return null;

  const [modules, lessons, objectives, objectiveConcepts, prerequisites] = await Promise.all([
    db.selectFrom('modules').select(['id', 'position', 'title', 'summary', 'milestone']).where('path_id', '=', pathId).orderBy('position').execute(),
    db
      .selectFrom('lessons')
      .select(['id', 'module_id', 'position', 'title', 'kind', 'est_minutes', 'current_version_id'])
      .where('path_id', '=', pathId)
      .orderBy('module_id')
      .orderBy('position')
      .execute(),
    db
      .selectFrom('learning_objectives')
      .select(['id', 'lesson_id', 'position', 'statement', 'bloom_level'])
      .where('path_id', '=', pathId)
      .orderBy('position')
      .execute(),
    db
      .selectFrom('objective_concepts as oc')
      .innerJoin('learning_objectives as o', 'o.id', 'oc.objective_id')
      .innerJoin('concepts as c', 'c.id', 'oc.concept_id')
      .select(['oc.objective_id', 'c.id as concept_id', 'c.name', 'c.slug'])
      .where('o.path_id', '=', pathId)
      .execute(),
    db
      .selectFrom('path_prerequisites as pp')
      .innerJoin('concepts as c', 'c.id', 'pp.concept_id')
      .select(['c.id', 'c.name', 'c.summary'])
      .where('pp.path_id', '=', pathId)
      .orderBy('c.name')
      .execute(),
  ]);

  const conceptsByObjective = new Map<string, { id: string; name: string; slug: string }[]>();
  for (const oc of objectiveConcepts) {
    const list = conceptsByObjective.get(oc.objective_id) ?? [];
    list.push({ id: oc.concept_id, name: oc.name, slug: oc.slug });
    conceptsByObjective.set(oc.objective_id, list);
  }
  const objectivesByLesson = new Map<string, { id: string; statement: string; bloom_level: BloomLevel; concepts: { id: string; name: string; slug: string }[] }[]>();
  for (const o of objectives) {
    const list = objectivesByLesson.get(o.lesson_id) ?? [];
    list.push({ id: o.id, statement: o.statement, bloom_level: o.bloom_level, concepts: conceptsByObjective.get(o.id) ?? [] });
    objectivesByLesson.set(o.lesson_id, list);
  }
  return {
    ...path,
    prerequisites,
    modules: modules.map((m) => ({
      ...m,
      lessons: lessons.filter((l) => l.module_id === m.id).map((l) => ({ ...l, objectives: objectivesByLesson.get(l.id) ?? [] })),
    })),
  };
}

export type PathTree = NonNullable<Awaited<ReturnType<typeof getPathTree>>>;

// ---------------------------------------------------------------------------
// Draft editing (RLS limits these to the owner's draft paths)
// ---------------------------------------------------------------------------

export async function updatePathText(db: Executor, pathId: string, patch: { title?: string; description?: string | null }) {
  const res = await db.updateTable('learning_paths').set(patch).where('id', '=', pathId).executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export async function renameModule(db: Executor, moduleId: string, title: string) {
  const res = await db.updateTable('modules').set({ title }).where('id', '=', moduleId).executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export async function renameLesson(db: Executor, lessonId: string, title: string) {
  const res = await db.updateTable('lessons').set({ title }).where('id', '=', lessonId).executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export async function getModuleRef(db: Executor, moduleId: string) {
  return db.selectFrom('modules').select(['id', 'path_id', 'position']).where('id', '=', moduleId).executeTakeFirst();
}

export async function getLessonRef(db: Executor, lessonId: string) {
  return db.selectFrom('lessons').select(['id', 'path_id', 'module_id', 'position']).where('id', '=', lessonId).executeTakeFirst();
}

/** Swaps a module with its neighbour. Positions are unique per path; the constraint is deferred. */
export async function moveModule(db: Executor, moduleId: string, direction: -1 | 1) {
  const mod = await getModuleRef(db, moduleId);
  if (!mod) return false;
  const neighbour = await db
    .selectFrom('modules')
    .select(['id', 'position'])
    .where('path_id', '=', mod.path_id)
    .where('position', direction < 0 ? '<' : '>', mod.position)
    .orderBy('position', direction < 0 ? 'desc' : 'asc')
    .limit(1)
    .executeTakeFirst();
  if (!neighbour) return false;
  await db.updateTable('modules').set({ position: neighbour.position }).where('id', '=', mod.id).execute();
  await db.updateTable('modules').set({ position: mod.position }).where('id', '=', neighbour.id).execute();
  return true;
}

export async function moveLesson(db: Executor, lessonId: string, direction: -1 | 1) {
  const lesson = await getLessonRef(db, lessonId);
  if (!lesson) return false;
  const neighbour = await db
    .selectFrom('lessons')
    .select(['id', 'position'])
    .where('module_id', '=', lesson.module_id)
    .where('position', direction < 0 ? '<' : '>', lesson.position)
    .orderBy('position', direction < 0 ? 'desc' : 'asc')
    .limit(1)
    .executeTakeFirst();
  if (!neighbour) return false;
  await db.updateTable('lessons').set({ position: neighbour.position }).where('id', '=', lesson.id).execute();
  await db.updateTable('lessons').set({ position: lesson.position }).where('id', '=', neighbour.id).execute();
  return true;
}

export async function deleteLesson(db: Executor, lessonId: string) {
  const res = await db.deleteFrom('lessons').where('id', '=', lessonId).executeTakeFirst();
  return Number(res.numDeletedRows) > 0;
}

export async function countLessonsInModule(db: Executor, moduleId: string) {
  const row = await db.selectFrom('lessons').select((eb) => eb.fn.countAll<string>().as('n')).where('module_id', '=', moduleId).executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function deleteModule(db: Executor, moduleId: string) {
  const res = await db.deleteFrom('modules').where('id', '=', moduleId).executeTakeFirst();
  return Number(res.numDeletedRows) > 0;
}

/** Recomputes the path's estimated time after lessons were removed. */
export async function refreshEstimatedMinutes(db: Executor, pathId: string) {
  await sql`
    update public.learning_paths p
    set estimated_minutes = coalesce((select sum(est_minutes) from public.lessons l where l.path_id = p.id), 0)
    where p.id = ${pathId}`.execute(db);
}

export async function setPathStatus(db: Executor, pathId: string, status: PathStatus, acceptedAt?: Date) {
  const res = await db
    .updateTable('learning_paths')
    .set({ status, ...(acceptedAt ? { accepted_at: acceptedAt } : {}) })
    .where('id', '=', pathId)
    .executeTakeFirst();
  return Number(res.numUpdatedRows) > 0;
}

export async function deletePath(db: Executor, pathId: string) {
  const res = await db.deleteFrom('learning_paths').where('id', '=', pathId).executeTakeFirst();
  return Number(res.numDeletedRows) > 0;
}

export async function enroll(db: Executor, userId: string, pathId: string, targetDate: string | null) {
  await db
    .insertInto('enrollments')
    .values({ user_id: userId, path_id: pathId, target_date: targetDate })
    .onConflict((oc) => oc.constraint('enrollments_user_path_key').doNothing())
    .execute();
}

export async function getEnrollment(db: Executor, userId: string, pathId: string) {
  return db.selectFrom('enrollments').select(['id', 'status', 'started_at', 'target_date']).where('user_id', '=', userId).where('path_id', '=', pathId).executeTakeFirst();
}
