'use server';
import { lessonsService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

/** Starts writing a lesson that has no content yet (called by the lesson page on first open). */
export async function startLessonAction(lessonId: string): Promise<ActionState> {
  const user = await requireUser();
  try {
    await lessonsService.requestLesson(serviceContext(), user.id, lessonId);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success', message: 'Started' };
}

export async function rewriteLessonAction(lessonId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await lessonsService.requestLesson(serviceContext(), user.id, lessonId, form.get('adjustment') ?? '');
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/lessons/${lessonId}`);
  return { status: 'success', message: 'Rewriting the lesson' };
}

/** intent: "complete" (and go to the next lesson when there is one) or "reopen". */
export async function setLessonCompletedAction(lessonId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const intent = form.get('intent');
  let next: { id: string } | null = null;
  let pathCompleted = false;
  try {
    ({ next, pathCompleted } = await lessonsService.setLessonCompleted(serviceContext(), user.id, lessonId, intent !== 'reopen'));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/lessons/${lessonId}`);
  revalidatePath('/home');
  revalidatePath('/paths', 'layout');
  if (intent === 'complete' && next) redirect(`/lessons/${next.id}`);
  return { status: 'success', message: intent === 'reopen' ? 'Marked as unread' : pathCompleted ? 'You’ve read every lesson in this path' : 'Marked as read' };
}

export async function updateReadingAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await lessonsService.updateReadingPreferences(serviceContext(), user.id, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  // Text size applies to the whole app.
  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Reading settings saved' };
}
