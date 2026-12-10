'use server';
import { assessmentsService, type AssessmentScope } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

function scopePath(scope: AssessmentScope, pathId: string) {
  return scope.kind === 'lesson_quiz' ? `/lessons/${scope.lessonId}` : `/paths/${pathId}`;
}

/** Asks for a new question set for a lesson or a module. The page shows its progress. */
export async function requestAssessmentAction(scope: AssessmentScope, pathId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await assessmentsService.requestAssessment(serviceContext(), user.id, scope);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(scopePath(scope, pathId));
  return { status: 'success', message: 'Writing your questions' };
}

/** Starts (or retakes) an assessment, then shows it. */
export async function startAttemptAction(assessmentId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await assessmentsService.startAttempt(serviceContext(), user.id, assessmentId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/assessments/${assessmentId}`);
  redirect(`/assessments/${assessmentId}#question-current`);
}

/** Checks one answer. The page re-renders with the verdict and explanation. */
export async function answerQuestionAction(assessmentId: string, attemptId: string, questionId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let complete = false;
  try {
    ({ complete } = await assessmentsService.answerQuestion(serviceContext(), user.id, { ...formObject(form), attemptId, questionId }));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/assessments/${assessmentId}`);
  if (complete) {
    revalidatePath('/paths', 'layout');
    revalidatePath('/lessons', 'layout');
  }
  return { status: 'success', message: complete ? 'Finished' : 'Answer checked' };
}
