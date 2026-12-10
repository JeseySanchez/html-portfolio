import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assessments, asSystem, asUser, curriculum, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let pathId: string;
let moduleId: string;
let lessonId: string;
let conceptId: string;

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  pathId = await asSystem(db, (tx) =>
    curriculum.insertPath(tx, {
      ownerId: alice,
      subjectId: null,
      goalId: null,
      title: 'Statistics basics',
      description: null,
      levelFrom: 0,
      levelTo: 2,
      estimatedMinutes: 20,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        {
          title: 'Describing data',
          summary: null,
          milestone: false,
          lessons: [{ title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [] }] }],
        },
      ],
    }),
  );
  const lesson = await db.selectFrom('lessons').select(['id', 'module_id']).where('path_id', '=', pathId).executeTakeFirstOrThrow();
  lessonId = lesson.id;
  moduleId = lesson.module_id;
  conceptId = (await db.insertInto('concepts').values({ slug: `mean-${lessonId}`, name: 'Mean' }).returning('id').executeTakeFirstOrThrow()).id;
});
afterAll(() => db.destroy());

async function saveQuiz(jobId: string | null = null) {
  return asSystem(db, (tx) =>
    assessments.insertAssessment(tx, {
      ownerId: alice,
      pathId,
      moduleId,
      lessonId,
      kind: 'lesson_quiz',
      title: 'Check your understanding',
      jobId,
      promptId: 'assessment',
      promptVersion: 1,
      model: 'm',
      questions: [
        { type: 'mcq', prompt: { stem: 'Mean of 2 and 4?', options: ['1', '2', '3', '4'] }, answerKey: { type: 'mcq', correct: 2 }, explanation: '(2+4)/2', difficulty: 1, conceptIds: [conceptId] },
        { type: 'true_false', prompt: { stem: 'The median is the middle value.' }, answerKey: { type: 'true_false', correct: true }, explanation: 'Yes.', difficulty: 1, conceptIds: [] },
      ],
    }),
  );
}

describe('assessments', () => {
  it('saves questions in order with concepts, and keeps the answer key from learners', async () => {
    const id = await saveQuiz();
    const questions = await asUser(db, alice, (tx) => assessments.listQuestions(tx, id));
    expect(questions.map((q) => [q.position, q.type])).toEqual([
      [1, 'mcq'],
      [2, 'true_false'],
    ]);
    expect(questions[0]!.concepts).toEqual([{ id: conceptId, name: 'Mean' }]);
    expect(questions[0]!.prompt).toEqual({ stem: 'Mean of 2 and 4?', options: ['1', '2', '3', '4'] });

    await expect(asUser(db, alice, (tx) => tx.selectFrom('questions').select('answer_key').execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.selectFrom('questions').select('explanation').execute())).rejects.toThrow(/permission denied/);
    expect((await asSystem(db, (tx) => assessments.getAnswerKey(tx, questions[0]!.id)))?.answer_key).toEqual({ type: 'mcq', correct: 2 });

    expect(await asUser(db, bob, (tx) => assessments.getAssessment(tx, id))).toBeUndefined();
    expect(await asUser(db, bob, (tx) => assessments.listQuestions(tx, id))).toEqual([]);
  });

  it('reuses the assessment a job already saved', async () => {
    const job = await db.insertInto('generation_jobs').values({ user_id: alice, kind: 'assessment.generate', payload: '{}', idempotency_key: `a:${lessonId}` }).returning('id').executeTakeFirstOrThrow();
    const first = await saveQuiz(job.id);
    expect(await saveQuiz(job.id)).toBe(first);
  });

  it('keeps one open attempt, records each answer once, and lets learners write nothing', async () => {
    const id = await saveQuiz();
    const [q1] = await asUser(db, alice, (tx) => assessments.listQuestions(tx, id));
    const attempt = await asSystem(db, (tx) => assessments.startAttempt(tx, alice, id));
    expect((await asSystem(db, (tx) => assessments.startAttempt(tx, alice, id))).id).toBe(attempt.id);

    const response = { attemptId: attempt.id, questionId: q1!.id, userId: alice, answer: { choice: 2 }, isCorrect: true, score: 1, grader: 'auto' as const, feedback: null, rubricResults: null, model: null, latencyMs: 3 };
    expect(await asSystem(db, (tx) => assessments.insertResponse(tx, response))).toMatchObject({ id: expect.any(String) });
    expect(await asSystem(db, (tx) => assessments.insertResponse(tx, { ...response, isCorrect: false, score: 0 }))).toBeNull();
    await asSystem(db, (tx) => assessments.completeAttempt(tx, attempt.id, { score: 0.5, correctCount: 1 }));
    expect((await asUser(db, alice, (tx) => assessments.getAttempt(tx, attempt.id)))?.status).toBe('completed');
    // A new attempt can start once the last one is complete.
    expect((await asSystem(db, (tx) => assessments.startAttempt(tx, alice, id))).id).not.toBe(attempt.id);

    expect(await asUser(db, alice, (tx) => assessments.listResponses(tx, attempt.id))).toHaveLength(1);
    expect(await asUser(db, bob, (tx) => assessments.listResponses(tx, attempt.id))).toEqual([]);

    await expect(asUser(db, alice, (tx) => tx.insertInto('assessment_attempts').values({ user_id: alice, assessment_id: id }).execute())).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, alice, (tx) =>
        tx.insertInto('responses').values({ attempt_id: attempt.id, question_id: q1!.id, user_id: alice, answer: '{}', is_correct: true, score: 1, grader: 'auto' }).execute(),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('responses').set({ is_correct: true }).where('attempt_id', '=', attempt.id).execute())).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('assessment_attempts').set({ score: 1 }).where('id', '=', attempt.id).execute())).rejects.toThrow(/permission denied/);
  });
});
