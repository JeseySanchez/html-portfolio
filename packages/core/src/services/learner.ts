import { asUser, curriculum, learner, lessons, type Executor } from '@lumen/db';
import { CONCEPT_STATE_LABEL, estimateMastery, MASTERY, responseWeight, type ConceptState, type MasteryExplain } from '../domain';
import { retrievability } from '../domain/srs';
import { ServiceError, type ServiceContext } from './context';

// The learner model (F9, D-029): evidence in, estimates out. Evidence is written in the same
// transaction as the graded work it comes from, then the affected concepts are re-estimated.

/** Re-estimates these concepts from all of their evidence and stores the result. */
export async function recomputeConcepts(tx: Executor, userId: string, conceptIds: string[], now: Date) {
  const ids = [...new Set(conceptIds)];
  if (ids.length === 0) return;
  const [evidence, previous, cards] = await Promise.all([learner.listEvidence(tx, userId, ids), learner.getStates(tx, userId, ids), learner.conceptCardSchedules(tx, userId, ids)]);
  const before = new Map(previous.map((s) => [s.concept_id, s.state]));
  for (const conceptId of ids) {
    // With flashcards for the concept, the estimate is scaled by how well they are remembered now.
    const recall = cards.filter((c) => c.concept_id === conceptId).map((c) => retrievability(c, now)).filter((r): r is number => r !== null);
    const estimate = estimateMastery(
      evidence.filter((e) => e.conceptId === conceptId),
      now,
      { previousState: before.get(conceptId) ?? null, retrievability: recall.length > 0 ? recall.reduce((a, b) => a + b, 0) / recall.length : null },
    );
    if (!estimate) continue;
    await learner.upsertState(tx, { userId, conceptId, ...estimate });
  }
}

/**
 * Evidence from one quiz or test answer, for every concept the question tests. Called inside the
 * transaction that stores the response (service role).
 */
export async function recordResponseEvidence(
  tx: Executor,
  input: { userId: string; responseId: string; questionId: string; score: number; grader: 'auto' | 'ai'; difficulty: number; pathId: string; occurredAt: Date; now: Date },
) {
  const conceptIds = await learner.questionConceptIds(tx, input.questionId);
  if (conceptIds.length === 0) return;
  const since = new Date(input.occurredAt.getTime() - MASTERY.repeatWindowHours * 3_600_000);
  const repeated = await learner.answeredSince(tx, input.userId, input.questionId, since, input.responseId);
  const weight = responseWeight({ difficulty: input.difficulty, grader: input.grader, repeated });
  await learner.insertEvidence(
    tx,
    conceptIds.map((conceptId) => ({
      userId: input.userId,
      conceptId,
      type: 'assessment' as const,
      outcome: input.score,
      weight,
      sourceType: 'response' as const,
      sourceId: input.responseId,
      pathId: input.pathId,
      occurredAt: input.occurredAt,
    })),
  );
  await recomputeConcepts(tx, input.userId, conceptIds, input.now);
}

export type ConceptUnderstanding = {
  id: string;
  name: string;
  summary: string | null;
  lesson: { id: string; title: string };
  moduleId: string;
  state: ConceptState;
  label: string;
  mastery: number | null;
  explain: MasteryExplain | null;
};

/** What the learner knows of each concept a path teaches, in path order. */
export async function getPathUnderstanding(ctx: ServiceContext, userId: string, pathId: string) {
  return asUser(ctx.db, userId, async (tx) => {
    const tree = await curriculum.getPathTree(tx, pathId);
    if (!tree || tree.owner_id !== userId) throw new ServiceError('not_found', 'This learning path doesn’t exist or isn’t yours.');
    const rows = await learner.pathConcepts(tx, pathId);
    const first = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!first.has(r.concept_id)) first.set(r.concept_id, r);
    const conceptIds = [...first.keys()];
    const [states, progress] = await Promise.all([learner.getStates(tx, userId, conceptIds), lessons.listPathProgress(tx, userId, pathId)]);
    const stateById = new Map(states.map((s) => [s.concept_id, s]));
    const opened = new Set(progress.map((p) => p.lesson_id));
    const openedConcepts = new Set(rows.filter((r) => opened.has(r.lesson_id)).map((r) => r.concept_id));

    const concepts: ConceptUnderstanding[] = [...first.values()].map((r) => {
      const s = stateById.get(r.concept_id);
      const state: ConceptState = s ? s.state : openedConcepts.has(r.concept_id) ? 'introduced' : 'unseen';
      const explain = s ? (s.explain as MasteryExplain) : null;
      return {
        id: r.concept_id,
        name: r.name,
        summary: r.summary,
        lesson: { id: r.lesson_id, title: r.lesson_title },
        moduleId: r.module_id,
        state,
        label: explain?.needsReview ? 'Needs review' : CONCEPT_STATE_LABEL[state],
        mastery: s ? s.mastery : null,
        explain,
      };
    });
    const counts = { unseen: 0, introduced: 0, practicing: 0, proficient: 0, mastered: 0 } satisfies Record<ConceptState, number>;
    for (const c of concepts) counts[c.state]++;
    return { path: { id: tree.id, title: tree.title, status: tree.status }, modules: tree.modules.map((m) => ({ id: m.id, title: m.title })), concepts, counts };
  });
}
export type PathUnderstanding = Awaited<ReturnType<typeof getPathUnderstanding>>;
