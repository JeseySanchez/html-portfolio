import { sql } from 'kysely';
import type { Executor } from '../client';
import type { EvidenceTypeValue } from '../schema';

// The learner model (F9). Written by services only (asSystem); learners read their own rows.

export type EvidenceRow = {
  userId: string;
  conceptId: string;
  type: EvidenceTypeValue;
  outcome: number;
  weight: number;
  sourceType: 'response' | 'card_review';
  sourceId: string;
  pathId: string | null;
  occurredAt: Date;
};

/** Appends evidence; an item already recorded for the same source and concept is skipped. */
export async function insertEvidence(db: Executor, rows: EvidenceRow[]) {
  if (rows.length === 0) return;
  await db
    .insertInto('mastery_evidence')
    .values(
      rows.map((r) => ({
        user_id: r.userId,
        concept_id: r.conceptId,
        evidence_type: r.type,
        outcome: r.outcome,
        weight: r.weight,
        source_type: r.sourceType,
        source_id: r.sourceId,
        path_id: r.pathId,
        occurred_at: r.occurredAt,
      })),
    )
    .onConflict((oc) => oc.columns(['source_type', 'source_id', 'concept_id']).doNothing())
    .execute();
}

/** All evidence for these concepts, oldest first. */
export async function listEvidence(db: Executor, userId: string, conceptIds: string[]) {
  if (conceptIds.length === 0) return [];
  const rows = await db
    .selectFrom('mastery_evidence')
    .select(['concept_id', 'evidence_type', 'outcome', 'weight', 'occurred_at'])
    .where('user_id', '=', userId)
    .where('concept_id', 'in', conceptIds)
    .orderBy('occurred_at')
    .execute();
  return rows.map((r) => ({ conceptId: r.concept_id, type: r.evidence_type, outcome: Number(r.outcome), weight: Number(r.weight), occurredAt: r.occurred_at }));
}

const STATE_COLUMNS = ['concept_id', 'mastery', 'confidence', 'state', 'evidence_count', 'evidence_types', 'first_evidence_at', 'last_evidence_at', 'explain', 'updated_at'] as const;

export async function getStates(db: Executor, userId: string, conceptIds?: string[]) {
  if (conceptIds && conceptIds.length === 0) return [];
  let q = db.selectFrom('learner_concept_states').select(STATE_COLUMNS).where('user_id', '=', userId);
  if (conceptIds) q = q.where('concept_id', 'in', conceptIds);
  const rows = await q.execute();
  return rows.map((r) => ({ ...r, mastery: Number(r.mastery), confidence: Number(r.confidence) }));
}

export async function upsertState(
  db: Executor,
  row: {
    userId: string;
    conceptId: string;
    mastery: number;
    confidence: number;
    state: 'practicing' | 'proficient' | 'mastered';
    evidenceCount: number;
    evidenceTypes: number;
    firstEvidenceAt: Date;
    lastEvidenceAt: Date;
    explain: unknown;
  },
) {
  const values = {
    mastery: row.mastery,
    confidence: row.confidence,
    state: row.state,
    evidence_count: row.evidenceCount,
    evidence_types: row.evidenceTypes,
    first_evidence_at: row.firstEvidenceAt,
    last_evidence_at: row.lastEvidenceAt,
    explain: JSON.stringify(row.explain),
  };
  await db
    .insertInto('learner_concept_states')
    .values({ user_id: row.userId, concept_id: row.conceptId, ...values })
    .onConflict((oc) => oc.columns(['user_id', 'concept_id']).doUpdateSet({ ...values, updated_at: sql`now()` }))
    .execute();
}

/** Concepts a question tests. */
export async function questionConceptIds(db: Executor, questionId: string) {
  const rows = await db.selectFrom('question_concepts').select('concept_id').where('question_id', '=', questionId).execute();
  return rows.map((r) => r.concept_id);
}

/** Whether the learner answered this question in another response since `since` (a quick retake). */
export async function answeredSince(db: Executor, userId: string, questionId: string, since: Date, exceptResponseId: string) {
  const row = await db
    .selectFrom('responses')
    .select('id')
    .where('user_id', '=', userId)
    .where('question_id', '=', questionId)
    .where('created_at', '>=', since)
    .where('id', '!=', exceptResponseId)
    .limit(1)
    .executeTakeFirst();
  return Boolean(row);
}

/** Every concept a path teaches, with the lesson and module where it first appears (in path order). */
export async function pathConcepts(db: Executor, pathId: string) {
  return db
    .selectFrom('lessons')
    .innerJoin('modules', 'modules.id', 'lessons.module_id')
    .innerJoin('learning_objectives', 'learning_objectives.lesson_id', 'lessons.id')
    .innerJoin('objective_concepts', 'objective_concepts.objective_id', 'learning_objectives.id')
    .innerJoin('concepts', 'concepts.id', 'objective_concepts.concept_id')
    .select(['concepts.id as concept_id', 'concepts.name', 'concepts.summary', 'lessons.id as lesson_id', 'lessons.title as lesson_title', 'modules.id as module_id', 'modules.position as module_position', 'lessons.position as lesson_position', 'learning_objectives.position as objective_position'])
    .where('lessons.path_id', '=', pathId)
    .orderBy('modules.position')
    .orderBy('lessons.position')
    .orderBy('learning_objectives.position')
    .execute();
}

/** Memory state of the reviewed, unsuspended cards that practise these concepts (F11). */
export async function conceptCardSchedules(db: Executor, userId: string, conceptIds: string[]) {
  if (conceptIds.length === 0) return [];
  return db
    .selectFrom('flashcard_concepts')
    .innerJoin('flashcards', 'flashcards.id', 'flashcard_concepts.card_id')
    .innerJoin('card_schedules', 'card_schedules.card_id', 'flashcards.id')
    .select([
      'flashcard_concepts.concept_id',
      'card_schedules.state',
      'card_schedules.due_at',
      'card_schedules.stability',
      'card_schedules.difficulty',
      'card_schedules.elapsed_days',
      'card_schedules.scheduled_days',
      'card_schedules.learning_steps',
      'card_schedules.reps',
      'card_schedules.lapses',
      'card_schedules.last_review_at',
    ])
    .where('flashcards.user_id', '=', userId)
    .where('flashcards.suspended', '=', false)
    .where('card_schedules.state', '>', 0)
    .where('flashcard_concepts.concept_id', 'in', conceptIds)
    .execute();
}

/** Prerequisite edges into these concepts (one step back), as prerequisite → dependent. */
export async function prerequisiteEdgesInto(db: Executor, conceptIds: string[]) {
  if (conceptIds.length === 0) return [];
  const rows = await db
    .selectFrom('concept_edges')
    .select(['from_concept_id', 'to_concept_id'])
    .where('kind', '=', 'prerequisite')
    .where('to_concept_id', 'in', conceptIds)
    .execute();
  return rows.map((r) => ({ from: r.from_concept_id, to: r.to_concept_id }));
}

export async function conceptNames(db: Executor, conceptIds: string[]) {
  if (conceptIds.length === 0) return [];
  return db.selectFrom('concepts').select(['id', 'name']).where('id', 'in', conceptIds).execute();
}
