import { sql } from 'kysely';
import type { Executor } from '../client';
import type { AssessmentKind, QuestionType } from '../schema';
import { passageValues, PASSAGE_COLUMNS, type NewPassage } from './passages';

// Assessments are written by services (asSystem). Learners read their own through RLS; the answer key
// and explanation columns are not granted to them, so they are only ever read with asSystem.

const ASSESSMENT_COLUMNS = ['id', 'owner_id', 'path_id', 'module_id', 'lesson_id', 'notebook_id', 'kind', 'title', 'question_count', 'model', 'created_at'] as const;

export interface NewQuestion {
  type: QuestionType;
  prompt: unknown;
  answerKey: unknown;
  explanation: string;
  difficulty: number;
  conceptIds: string[];
  /** Source quizzes: the passage the question was written from. */
  passage?: NewPassage;
}

export interface NewAssessment {
  ownerId: string;
  /** Course quizzes: path and module (and lesson for a lesson quiz). Source quizzes: the notebook. */
  pathId: string | null;
  moduleId: string | null;
  lessonId: string | null;
  notebookId?: string | null;
  kind: AssessmentKind;
  title: string;
  jobId: string | null;
  promptId: string;
  promptVersion: number;
  model: string;
  questions: NewQuestion[];
}

/** Saves an assessment and its questions. Returns the existing id when the job already saved one (retry). */
export async function insertAssessment(db: Executor, input: NewAssessment): Promise<string> {
  if (input.jobId) {
    const existing = await db.selectFrom('assessments').select('id').where('generation_job_id', '=', input.jobId).executeTakeFirst();
    if (existing) return existing.id;
  }
  const { id } = await db
    .insertInto('assessments')
    .values({
      owner_id: input.ownerId,
      path_id: input.pathId,
      module_id: input.moduleId,
      lesson_id: input.lessonId,
      notebook_id: input.notebookId ?? null,
      kind: input.kind,
      title: input.title,
      question_count: input.questions.length,
      generation_job_id: input.jobId,
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
      model: input.model,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const rows = await db
    .insertInto('questions')
    .values(
      input.questions.map((q, i) => ({
        assessment_id: id,
        position: i + 1,
        type: q.type,
        prompt: JSON.stringify(q.prompt),
        answer_key: JSON.stringify(q.answerKey),
        explanation: q.explanation,
        difficulty: q.difficulty,
        ...passageValues(q.passage),
      })),
    )
    .returning(['id', 'position'])
    .execute();
  const links = rows.flatMap((r) => [...new Set(input.questions[r.position - 1]!.conceptIds)].map((concept_id) => ({ question_id: r.id, concept_id })));
  if (links.length > 0) await db.insertInto('question_concepts').values(links).execute();
  return id;
}

export async function getAssessment(db: Executor, assessmentId: string) {
  return db.selectFrom('assessments').select(ASSESSMENT_COLUMNS).where('id', '=', assessmentId).executeTakeFirst();
}

/** Assessments for a lesson (quizzes), a module (tests) or a notebook (source quizzes), newest first. */
export async function listFor(db: Executor, ownerId: string, scope: { lessonId: string } | { moduleId: string; kind: AssessmentKind } | { notebookId: string }) {
  let q = db.selectFrom('assessments').select(ASSESSMENT_COLUMNS).where('owner_id', '=', ownerId);
  if ('lessonId' in scope) q = q.where('lesson_id', '=', scope.lessonId);
  else if ('notebookId' in scope) q = q.where('notebook_id', '=', scope.notebookId);
  else q = q.where('module_id', '=', scope.moduleId).where('kind', '=', scope.kind);
  return q.orderBy('created_at', 'desc').execute();
}

export async function listForPath(db: Executor, ownerId: string, pathId: string) {
  return db.selectFrom('assessments').select(ASSESSMENT_COLUMNS).where('owner_id', '=', ownerId).where('path_id', '=', pathId).orderBy('created_at', 'desc').execute();
}

/** The public part of each question (what RLS lets the learner read), with concept ids. */
export async function listQuestions(db: Executor, assessmentId: string) {
  const rows = await db.selectFrom('questions').select(['id', 'position', 'type', 'prompt', 'difficulty']).where('assessment_id', '=', assessmentId).orderBy('position').execute();
  const concepts =
    rows.length === 0
      ? []
      : await db
          .selectFrom('question_concepts as qc')
          .innerJoin('concepts as c', 'c.id', 'qc.concept_id')
          .select(['qc.question_id', 'c.id', 'c.name'])
          .where(
            'qc.question_id',
            'in',
            rows.map((r) => r.id),
          )
          .execute();
  return rows.map((r) => ({ ...r, concepts: concepts.filter((c) => c.question_id === r.id).map((c) => ({ id: c.id, name: c.name })) }));
}

/** Answer key and explanation. System only (the columns are not granted to learners). */
export async function getAnswerKey(db: Executor, questionId: string) {
  return db.selectFrom('questions').select(['id', 'assessment_id', 'type', 'prompt', 'answer_key', 'explanation', 'difficulty']).where('id', '=', questionId).executeTakeFirst();
}

/** Answer keys, explanations and source passages. System only. */
export async function getAnswerKeys(db: Executor, assessmentId: string) {
  return db
    .selectFrom('questions')
    .select(['id', 'answer_key', 'explanation', ...PASSAGE_COLUMNS])
    .where('assessment_id', '=', assessmentId)
    .execute();
}

// ---------------------------------------------------------------------------
// Attempts and responses
// ---------------------------------------------------------------------------

const ATTEMPT_COLUMNS = ['id', 'assessment_id', 'status', 'score', 'correct_count', 'started_at', 'completed_at'] as const;

export async function openAttempt(db: Executor, userId: string, assessmentId: string) {
  return db
    .selectFrom('assessment_attempts')
    .select(ATTEMPT_COLUMNS)
    .where('user_id', '=', userId)
    .where('assessment_id', '=', assessmentId)
    .where('status', '=', 'in_progress')
    .executeTakeFirst();
}

/** Returns the open attempt, starting one if there is none. */
export async function startAttempt(db: Executor, userId: string, assessmentId: string) {
  await db
    .insertInto('assessment_attempts')
    .values({ user_id: userId, assessment_id: assessmentId })
    .onConflict((oc) => oc.columns(['user_id', 'assessment_id']).where('status', '=', 'in_progress').doNothing())
    .execute();
  const row = await openAttempt(db, userId, assessmentId);
  if (!row) throw new Error('attempt not found after insert');
  return row;
}

export async function getAttempt(db: Executor, attemptId: string) {
  return db.selectFrom('assessment_attempts').select([...ATTEMPT_COLUMNS, 'user_id']).where('id', '=', attemptId).executeTakeFirst();
}

/** Locks an attempt so two answers to the same question can't both be graded. */
export async function lockAttempt(db: Executor, attemptId: string) {
  return db.selectFrom('assessment_attempts').select([...ATTEMPT_COLUMNS, 'user_id']).where('id', '=', attemptId).forUpdate().executeTakeFirst();
}

export async function listAttempts(db: Executor, userId: string, assessmentIds: string[]) {
  if (assessmentIds.length === 0) return [];
  return db
    .selectFrom('assessment_attempts')
    .select(ATTEMPT_COLUMNS)
    .where('user_id', '=', userId)
    .where('assessment_id', 'in', assessmentIds)
    .orderBy('started_at', 'desc')
    .execute();
}

const RESPONSE_COLUMNS = ['id', 'question_id', 'answer', 'is_correct', 'score', 'grader', 'feedback', 'rubric_results', 'created_at'] as const;

export async function listResponses(db: Executor, attemptId: string) {
  return db.selectFrom('responses').select(RESPONSE_COLUMNS).where('attempt_id', '=', attemptId).orderBy('created_at').execute();
}

export interface NewResponse {
  attemptId: string;
  questionId: string;
  userId: string;
  answer: unknown;
  isCorrect: boolean;
  score: number;
  grader: 'auto' | 'ai';
  feedback: string | null;
  rubricResults: unknown;
  model: string | null;
  latencyMs: number | null;
}

/** Stores a graded answer. Returns false if the question was already answered in this attempt. */
export async function insertResponse(db: Executor, r: NewResponse) {
  const row = await db
    .insertInto('responses')
    .values({
      attempt_id: r.attemptId,
      question_id: r.questionId,
      user_id: r.userId,
      answer: JSON.stringify(r.answer),
      is_correct: r.isCorrect,
      score: r.score,
      grader: r.grader,
      feedback: r.feedback,
      rubric_results: r.rubricResults === null ? null : JSON.stringify(r.rubricResults),
      model: r.model,
      latency_ms: r.latencyMs,
    })
    .onConflict((oc) => oc.columns(['attempt_id', 'question_id']).doNothing())
    .returning(['id', 'created_at'])
    .executeTakeFirst();
  return row ?? null;
}

export async function completeAttempt(db: Executor, attemptId: string, result: { score: number; correctCount: number }) {
  await db
    .updateTable('assessment_attempts')
    .set({ status: 'completed', score: result.score, correct_count: result.correctCount, completed_at: sql`now()` })
    .where('id', '=', attemptId)
    .where('status', '=', 'in_progress')
    .execute();
}
