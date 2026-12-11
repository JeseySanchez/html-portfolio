import {
  AiError,
  assessmentPrompt,
  assessmentRepairTurn,
  gradingPrompt,
  trimLessonForContext,
} from '@lumen/ai';
import {
  assessments,
  asSystem,
  asUser,
  curriculum,
  jobs,
  lessons,
  research,
  type Executor,
} from '@lumen/db';
import { z } from 'zod';
import {
  answerSchemas,
  gradeObjective,
  MAX_ASSESSMENT_SETS,
  normalizeAssessment,
  orderLessons,
  passageView,
  PRACTICE,
  QUESTION_COUNT,
  rubricScore,
  SHORT_ANSWER_CORRECT,
  summarizeAttempt,
  type AnswerKey,
  type AssessmentKind,
  type AssessmentScope,
  type ObjectiveAnswer,
  type QuestionPrompt,
  type QuestionType,
  STUDY,
  withoutCitationMarkers,
} from '../domain';

export type { AssessmentScope };
import { JobError, type JobHandler } from '../jobs/runner';
import { assertAiAllowed, assertWithinBudget, modelFor } from './ai-usage';
import { recordResponseEvidence } from './learner';
import { recordStudy } from './study';
import { ServiceError, validationError, type ServiceContext } from './context';

export const ASSESSMENT_JOB = 'assessment.generate';

const NOT_FOUND = 'That quiz was not found.';
const SCOPE_NOT_FOUND = 'That lesson or module was not found.';
/** Lesson text sent to the generator: per lesson for a quiz, shared across lessons for a module test. */
const QUIZ_MATERIAL_CHARS = 20_000;
const MODULE_MATERIAL_CHARS = 48_000;

const scopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lesson_quiz'), lessonId: z.uuid() }),
  z.object({ kind: z.literal('module_test'), moduleId: z.uuid() }),
]);
const jobPayloadSchema = z.object({ scope: scopeSchema });

const uuid = z.uuid();
function assertUuid(id: string, message = NOT_FOUND) {
  if (!uuid.safeParse(id).success) throw new ServiceError('not_found', message);
}
const targetOf = (scope: AssessmentScope) =>
  scope.kind === 'lesson_quiz' ? scope.lessonId : scope.moduleId;

// ---------------------------------------------------------------------------
// Scope: what a quiz or test is about, checked against ownership
// ---------------------------------------------------------------------------

async function loadScope(db: Executor, userId: string, scope: AssessmentScope) {
  const ref =
    scope.kind === 'lesson_quiz'
      ? await curriculum
          .getLessonRef(db, scope.lessonId)
          .then((r) => (r ? { pathId: r.path_id, moduleId: r.module_id } : undefined))
      : await curriculum
          .getModuleRef(db, scope.moduleId)
          .then((r) => (r ? { pathId: r.path_id, moduleId: r.id } : undefined));
  if (!ref) throw new ServiceError('not_found', SCOPE_NOT_FOUND);
  const tree = await curriculum.getPathTree(db, ref.pathId);
  if (!tree || tree.owner_id !== userId) throw new ServiceError('not_found', SCOPE_NOT_FOUND);
  if (tree.status === 'draft')
    throw new ServiceError('conflict', 'Start this learning path before taking quizzes.');
  const module = tree.modules.find((m) => m.id === ref.moduleId)!;
  const lessonsInScope =
    scope.kind === 'lesson_quiz'
      ? module.lessons.filter((l) => l.id === scope.lessonId)
      : orderLessons([module]);
  return {
    tree,
    module,
    lessonsInScope,
    lesson: scope.kind === 'lesson_quiz' ? lessonsInScope[0]! : null,
  };
}

/** Lessons in the scope that have been written, with their text. */
async function writtenLessons(
  db: Executor,
  list: { id: string; title: string; current_version_id: string | null }[],
) {
  const out: { id: string; title: string; markdown: string }[] = [];
  for (const l of list) {
    if (!l.current_version_id) continue;
    const v = await lessons.getVersion(db, l.current_version_id);
    if (v?.status === 'ready')
      out.push({ id: l.id, title: l.title, markdown: withoutCitationMarkers(v.content_md) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Creating question sets
// ---------------------------------------------------------------------------

/** The quiz area of a lesson or module: existing sets with the learner's best score, and any set being written. */
export async function getScopeSummary(
  ctx: ServiceContext,
  userId: string,
  rawScope: AssessmentScope,
) {
  const parsed = scopeSchema.safeParse(rawScope);
  if (!parsed.success) throw new ServiceError('not_found', SCOPE_NOT_FOUND);
  const scope = parsed.data;
  return asUser(ctx.db, userId, async (tx) => {
    const { lessonsInScope } = await loadScope(tx, userId, scope);
    const sets = await assessments.listFor(
      tx,
      userId,
      scope.kind === 'lesson_quiz'
        ? { lessonId: scope.lessonId }
        : { moduleId: scope.moduleId, kind: 'module_test' },
    );
    const [attempts, job] = await Promise.all([
      assessments.listAttempts(
        tx,
        userId,
        sets.map((s) => s.id),
      ),
      jobs.latestJobForTarget(tx, userId, ASSESSMENT_JOB, targetOf(scope)),
    ]);
    const hasMaterial = lessonsInScope.some((l) => l.current_version_id !== null);
    return {
      sets: sets.map((s) => {
        const mine = attempts.filter((a) => a.assessment_id === s.id);
        const completed = mine.filter((a) => a.status === 'completed');
        return {
          id: s.id,
          title: s.title,
          questionCount: s.question_count,
          createdAt: s.created_at,
          attempts: completed.length,
          bestScore:
            completed.length > 0 ? Math.max(...completed.map((a) => Number(a.score ?? 0))) : null,
          inProgress: mine.some((a) => a.status === 'in_progress'),
        };
      }),
      job:
        job &&
        (job.status === 'queued' ||
          job.status === 'running' ||
          (job.status === 'failed' && !sets.some((s) => s.created_at > job.created_at)))
          ? job
          : null,
      hasMaterial,
      canCreateMore: sets.length < MAX_ASSESSMENT_SETS,
    };
  });
}
export type AssessmentScopeSummary = Awaited<ReturnType<typeof getScopeSummary>>;

/**
 * Starts writing a question set for a lesson (5 questions) or a module (10). Needs at least one written
 * lesson to ground the questions. Idempotent while a set is being written.
 */
export async function requestAssessment(ctx: ServiceContext, userId: string, rawScope: unknown) {
  const parsed = scopeSchema.safeParse(rawScope);
  if (!parsed.success) throw new ServiceError('not_found', SCOPE_NOT_FOUND);
  const scope = parsed.data;
  const target = targetOf(scope);
  const { latest, setCount, hasMaterial } = await asUser(ctx.db, userId, async (tx) => {
    const { lessonsInScope } = await loadScope(tx, userId, scope);
    const sets = await assessments.listFor(
      tx,
      userId,
      scope.kind === 'lesson_quiz'
        ? { lessonId: scope.lessonId }
        : { moduleId: scope.moduleId, kind: 'module_test' },
    );
    return {
      latest: await jobs.latestJobForTarget(tx, userId, ASSESSMENT_JOB, target),
      setCount: sets.length,
      hasMaterial: lessonsInScope.some((l) => l.current_version_id !== null),
    };
  });
  if (latest && (latest.status === 'queued' || latest.status === 'running'))
    return { jobId: latest.id, created: false };
  if (!hasMaterial) {
    throw new ServiceError(
      'conflict',
      scope.kind === 'lesson_quiz'
        ? 'Open the lesson first: the quiz is written from it.'
        : 'Read at least one lesson in this module first.',
    );
  }
  if (setCount >= MAX_ASSESSMENT_SETS)
    throw new ServiceError(
      'conflict',
      'You have the most question sets we keep for this. Retake one of them instead.',
    );

  await assertAiAllowed(
    ctx,
    userId,
    'ai_assessment',
    'You have created many quizzes recently. Please try again later today.',
  );
  const { id, created } = await asSystem(ctx.db, (tx) =>
    jobs.enqueueJob(tx, {
      userId,
      kind: ASSESSMENT_JOB,
      payload: { scope },
      idempotencyKey: `assessment:${target}:${latest?.id ?? 'first'}`,
      maxAttempts: 3,
      targetId: target,
    }),
  );
  return { jobId: id, created };
}

/** Worker handler: writes, validates (one repair round) and saves a question set. */
export const generateAssessmentJob: JobHandler = async ({ ctx, job, progress, cancelled }) => {
  const parsed = jobPayloadSchema.safeParse(job.payload);
  if (!parsed.success || !job.user_id)
    throw new JobError('This request is invalid.', false, 'bad assessment job payload');
  const userId = job.user_id;
  const { scope } = parsed.data;

  const loaded = await asSystem(ctx.db, async (tx) => {
    const s = await loadScope(tx, userId, scope).catch((error) => {
      if (error instanceof ServiceError)
        throw new JobError('This lesson or module is no longer available.', false, error.message);
      throw error;
    });
    const written = await writtenLessons(tx, s.lessonsInScope);
    const earlier = await assessments.listFor(
      tx,
      userId,
      scope.kind === 'lesson_quiz'
        ? { lessonId: scope.lessonId }
        : { moduleId: scope.moduleId, kind: 'module_test' },
    );
    const avoid: string[] = [];
    for (const a of earlier.slice(0, 2))
      avoid.push(
        ...(await assessments.listQuestions(tx, a.id)).map((q) =>
          (q.prompt as QuestionPrompt).stem.slice(0, 200),
        ),
      );
    return { ...s, written, avoid };
  });
  if (loaded.written.length === 0)
    throw new JobError(
      'Read the lesson first: the quiz is written from it.',
      false,
      'no written lessons',
    );
  await assertWithinBudget(ctx, userId).catch((error) => {
    throw error instanceof ServiceError ? new JobError(error.message, false) : error;
  });

  const kind: AssessmentKind = scope.kind;
  const objectives = loaded.lessonsInScope.flatMap((l) => l.objectives);
  const concepts = new Map<string, { id: string; name: string }>();
  for (const o of objectives)
    for (const c of o.concepts) concepts.set(c.slug, { id: c.id, name: c.name });
  const perLesson =
    kind === 'lesson_quiz'
      ? QUIZ_MATERIAL_CHARS
      : Math.floor(MODULE_MATERIAL_CHARS / loaded.written.length);
  const payload = assessmentPrompt.build({
    kind,
    pathTitle: loaded.tree.title,
    scopeTitle: kind === 'lesson_quiz' ? loaded.lesson!.title : loaded.module.title,
    levelFrom: loaded.tree.level_from,
    levelTo: loaded.tree.level_to,
    objectives: objectives.map((o) => o.statement),
    concepts: [...concepts].map(([key, c]) => ({ key, name: c.name })),
    material: loaded.written.map((l) => ({
      title: l.title,
      markdown: trimLessonForContext(l.markdown, perLesson),
    })),
    questionCount: QUESTION_COUNT[kind],
    avoidStems: loaded.avoid.slice(0, 20),
  });
  const request = {
    feature: assessmentPrompt.feature,
    promptId: assessmentPrompt.id,
    promptVersion: assessmentPrompt.version,
    schema: assessmentPrompt.schema,
  };
  const opts = { expectedCount: QUESTION_COUNT[kind], conceptKeys: [...concepts.keys()] };

  await progress(10, 'Writing questions');
  const model = modelFor(ctx, userId);
  let { data, record } = await model.generateStructured({ ...request, payload });
  let result = normalizeAssessment(data, opts);
  if (result.problems.length > 0) {
    await progress(60, 'Checking the questions');
    ({ data, record } = await model.generateStructured({
      ...request,
      payload: {
        system: payload.system,
        messages: [
          ...payload.messages,
          { role: 'assistant', content: JSON.stringify(data) },
          { role: 'user', content: assessmentRepairTurn(result.problems) },
        ],
      },
    }));
    result = normalizeAssessment(data, opts);
    if (result.problems.length > 0) {
      throw new JobError(
        'We couldn’t write a good set of questions this time. Please try again.',
        true,
        `assessment invalid after repair: ${result.problems.join(' | ')}`,
      );
    }
  }

  await progress(90, 'Saving');
  if (await cancelled()) return { cancelled: true };
  const assessmentId = await asSystem(ctx.db, (tx) =>
    assessments.insertAssessment(tx, {
      ownerId: userId,
      pathId: loaded.tree.id,
      moduleId: loaded.module.id,
      lessonId: loaded.lesson?.id ?? null,
      kind,
      title: result.title,
      jobId: job.id,
      promptId: assessmentPrompt.id,
      promptVersion: assessmentPrompt.version,
      model: record.model,
      questions: result.questions.map((q) => ({
        type: q.type,
        prompt: q.prompt,
        answerKey: q.answerKey,
        explanation: q.explanation,
        difficulty: q.difficulty,
        conceptIds: q.conceptKeys.map((k) => concepts.get(k)!.id),
      })),
    }),
  );
  return { assessmentId };
};

// ---------------------------------------------------------------------------
// Taking an assessment
// ---------------------------------------------------------------------------

/** What the learner may see of the answer once they have answered. */
function reveal(key: AnswerKey) {
  switch (key.type) {
    case 'mcq':
      return { type: 'mcq' as const, correctOption: key.correct };
    case 'true_false':
      return { type: 'true_false' as const, correctBoolean: key.correct };
    case 'fill_blank':
      return { type: 'fill_blank' as const, acceptedAnswers: key.accepted };
    case 'short_answer':
      return { type: 'short_answer' as const, modelAnswer: key.modelAnswer };
  }
}

/**
 * The assessment page: questions, the current attempt (open, else the latest finished one), the
 * graded answers with their explanations, and a summary once the attempt is complete.
 */
export async function getAssessment(ctx: ServiceContext, userId: string, assessmentId: string) {
  assertUuid(assessmentId);
  const base = await asUser(ctx.db, userId, async (tx) => {
    const a = await assessments.getAssessment(tx, assessmentId);
    if (!a || a.owner_id !== userId) throw new ServiceError('not_found', NOT_FOUND);
    // A course quiz sits in a module of a path; a source quiz (R4b) in a notebook.
    let course: {
      tree: { id: string; title: string };
      module: { id: string; title: string };
      lesson: { id: string; title: string } | undefined;
    } | null = null;
    let notebook: { id: string; title: string } | null = null;
    if (a.notebook_id) {
      const n = await research.getNotebook(tx, userId, a.notebook_id);
      if (!n) throw new ServiceError('not_found', NOT_FOUND);
      notebook = { id: n.id, title: n.title };
    } else {
      const tree = a.path_id ? await curriculum.getPathTree(tx, a.path_id) : undefined;
      const module = tree?.modules.find((m) => m.id === a.module_id);
      if (!tree || !module) throw new ServiceError('not_found', NOT_FOUND);
      course = {
        tree,
        module,
        lesson: a.lesson_id ? module.lessons.find((l) => l.id === a.lesson_id) : undefined,
      };
    }
    const scope = a.notebook_id
      ? { notebookId: a.notebook_id }
      : a.lesson_id
        ? { lessonId: a.lesson_id }
        : { moduleId: a.module_id!, kind: 'module_test' as const };
    const [questions, attempts, siblings] = await Promise.all([
      assessments.listQuestions(tx, a.id),
      assessments.listAttempts(tx, userId, [a.id]),
      assessments.listFor(tx, userId, scope),
    ]);
    const attempt =
      attempts.find((t) => t.status === 'in_progress') ??
      attempts.find((t) => t.status === 'completed') ??
      null;
    const responses = attempt ? await assessments.listResponses(tx, attempt.id) : [];
    return {
      a,
      course,
      notebook,
      questions,
      attempts,
      attempt,
      responses,
      setCount: siblings.length,
    };
  });
  const keys =
    base.responses.length > 0
      ? await asSystem(ctx.db, (tx) => assessments.getAnswerKeys(tx, assessmentId))
      : [];
  const keyById = new Map(keys.map((k) => [k.id, k]));
  const answers = Object.fromEntries(
    base.responses.map((r) => {
      const k = keyById.get(r.question_id)!;
      return [
        r.question_id,
        {
          answer: r.answer as Record<string, unknown>,
          isCorrect: r.is_correct,
          score: Number(r.score),
          grader: r.grader,
          feedback: r.feedback,
          rubric:
            (r.rubric_results as { criterion: string; met: boolean; note: string }[] | null) ??
            null,
          correct: reveal(k.answer_key as AnswerKey),
          explanation: k.explanation,
          passage: passageView(k),
        },
      ];
    }),
  );
  const questions = base.questions.map((q) => {
    const p = q.prompt as QuestionPrompt;
    return {
      id: q.id,
      position: q.position,
      type: q.type,
      stem: p.stem,
      options: p.options ?? [],
      concepts: q.concepts,
    };
  });
  const summary =
    base.attempt?.status === 'completed'
      ? summarizeAttempt({
          questions,
          responses: base.responses.map((r) => ({
            question_id: r.question_id,
            score: Number(r.score),
            is_correct: r.is_correct,
          })),
        })
      : null;
  return {
    assessment: {
      id: base.a.id,
      kind: base.a.kind,
      title: base.a.title,
      questionCount: base.a.question_count,
      createdAt: base.a.created_at,
    },
    path: base.course ? { id: base.course.tree.id, title: base.course.tree.title } : null,
    module: base.course ? { id: base.course.module.id, title: base.course.module.title } : null,
    lesson: base.course?.lesson
      ? { id: base.course.lesson.id, title: base.course.lesson.title }
      : null,
    notebook: base.notebook,
    questions,
    attempt: base.attempt
      ? {
          id: base.attempt.id,
          status: base.attempt.status,
          score: base.attempt.score === null ? null : Number(base.attempt.score),
          startedAt: base.attempt.started_at,
        }
      : null,
    answers,
    summary,
    history: base.attempts
      .filter((t) => t.status === 'completed')
      .map((t) => ({ id: t.id, score: Number(t.score ?? 0), completedAt: t.completed_at! })),
    canCreateMore: base.setCount < (base.notebook ? PRACTICE.maxQuizzes : MAX_ASSESSMENT_SETS),
    aiGrading: ctx.createTextModel !== null,
  };
}
export type AssessmentView = Awaited<ReturnType<typeof getAssessment>>;

/** Starts an attempt (or returns the open one). A finished attempt stays as history. */
export async function startAttempt(ctx: ServiceContext, userId: string, assessmentId: string) {
  assertUuid(assessmentId);
  const owned = await asUser(ctx.db, userId, (tx) => assessments.getAssessment(tx, assessmentId));
  if (!owned || owned.owner_id !== userId) throw new ServiceError('not_found', NOT_FOUND);
  const attempt = await asSystem(ctx.db, (tx) =>
    assessments.startAttempt(tx, userId, assessmentId),
  );
  return { attemptId: attempt.id };
}

const answerInputSchema = z.object({ attemptId: z.uuid(), questionId: z.uuid() });

/**
 * Grades one answer: instantly for multiple choice, true/false and fill-in; with the AI rubric grader
 * for short answers. Each question is answered once per attempt; the last answer completes the attempt.
 */
export async function answerQuestion(
  ctx: ServiceContext,
  userId: string,
  raw: Record<string, unknown>,
) {
  const ids = answerInputSchema.safeParse(raw);
  if (!ids.success) throw new ServiceError('not_found', NOT_FOUND);
  const { attemptId, questionId } = ids.data;

  const { question, key, attempt } = await asSystem(ctx.db, async (tx) => {
    const attempt = await assessments.getAttempt(tx, attemptId);
    if (!attempt || attempt.user_id !== userId) throw new ServiceError('not_found', NOT_FOUND);
    const question = await assessments.getAnswerKey(tx, questionId);
    if (!question || question.assessment_id !== attempt.assessment_id)
      throw new ServiceError('not_found', NOT_FOUND);
    if (attempt.status !== 'in_progress')
      throw new ServiceError(
        'conflict',
        'This attempt is finished. Start a new one to answer again.',
      );
    const answered = (await assessments.listResponses(tx, attemptId)).some(
      (r) => r.question_id === questionId,
    );
    if (answered) throw new ServiceError('conflict', 'You have already answered this question.');
    return { question, key: question.answer_key as AnswerKey, attempt };
  });

  const type = question.type as QuestionType;
  const parsed = answerSchemas[type].safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);

  const started = Date.now();
  let graded: {
    isCorrect: boolean;
    score: number;
    grader: 'auto' | 'ai';
    feedback: string | null;
    rubric: unknown;
    model: string | null;
    answer: unknown;
  };
  if (key.type === 'short_answer') {
    const text = (parsed.data as { text: string }).text;
    await assertAiAllowed(
      ctx,
      userId,
      'ai_grading',
      'You have submitted many written answers recently. Please try again in a little while.',
    );
    try {
      const { data, record } = await modelFor(ctx, userId).generateStructured({
        feature: gradingPrompt.feature,
        promptId: gradingPrompt.id,
        promptVersion: gradingPrompt.version,
        schema: gradingPrompt.schema,
        payload: gradingPrompt.build({
          stem: (question.prompt as QuestionPrompt).stem,
          modelAnswer: key.modelAnswer,
          criteria: key.criteria,
          answer: text,
        }),
      });
      // A missing result counts as not met; extra results are ignored.
      const rubric = key.criteria.map((criterion, i) => ({
        criterion,
        met: data.criteria[i]?.met === true,
        note: (data.criteria[i]?.note ?? '').slice(0, 300),
      }));
      const score = rubricScore(rubric.map((r) => r.met));
      graded = {
        isCorrect: score >= SHORT_ANSWER_CORRECT,
        score,
        grader: 'ai',
        feedback: data.feedback.slice(0, 2000),
        rubric,
        model: record.model,
        answer: { text },
      };
    } catch (error) {
      if (error instanceof AiError) {
        throw new ServiceError(
          'ai_failed',
          error.retryable
            ? 'Your answer couldn’t be checked just now. It hasn’t been saved; please try again in a moment.'
            : 'Your answer couldn’t be checked. It hasn’t been saved; please try again.',
        );
      }
      throw error;
    }
  } else {
    const answer = parsed.data as ObjectiveAnswer;
    const isCorrect = gradeObjective(key, answer);
    graded = {
      isCorrect,
      score: isCorrect ? 1 : 0,
      grader: 'auto',
      feedback: null,
      rubric: null,
      model: null,
      answer,
    };
  }

  return asSystem(ctx.db, async (tx) => {
    const locked = await assessments.lockAttempt(tx, attemptId);
    if (!locked || locked.status !== 'in_progress')
      throw new ServiceError(
        'conflict',
        'This attempt is finished. Start a new one to answer again.',
      );
    const saved = await assessments.insertResponse(tx, {
      attemptId,
      questionId,
      userId,
      answer: graded.answer,
      isCorrect: graded.isCorrect,
      score: graded.score,
      grader: graded.grader,
      feedback: graded.feedback,
      rubricResults: graded.rubric,
      model: graded.model,
      latencyMs: Date.now() - started,
    });
    if (!saved) throw new ServiceError('conflict', 'You have already answered this question.');
    const owner = await assessments.getAssessment(tx, attempt.assessment_id);
    // Source quizzes practise no course concepts, so they never move the learner model.
    if (owner?.path_id)
      await recordResponseEvidence(tx, {
        userId,
        responseId: saved.id,
        questionId,
        score: graded.score,
        grader: graded.grader,
        difficulty: question.difficulty,
        pathId: owner.path_id,
        occurredAt: saved.created_at,
        now: ctx.now(),
      });
    const [questions, responses] = await Promise.all([
      assessments.listQuestions(tx, attempt.assessment_id),
      assessments.listResponses(tx, attemptId),
    ]);
    const complete = responses.length >= questions.length;
    if (complete) {
      const s = summarizeAttempt({
        questions,
        responses: responses.map((r) => ({
          question_id: r.question_id,
          score: Number(r.score),
          is_correct: r.is_correct,
        })),
      });
      await assessments.completeAttempt(tx, attemptId, {
        score: s.score,
        correctCount: s.correctCount,
      });
    }
    const now = ctx.now();
    await recordStudy(tx, userId, now, {
      answers: 1,
      assessmentSeconds: complete
        ? Math.min(
            STUDY.maxAttemptSeconds,
            Math.max(0, (now.getTime() - attempt.started_at.getTime()) / 1000),
          )
        : 0,
    });
    return { isCorrect: graded.isCorrect, score: graded.score, complete };
  });
}
