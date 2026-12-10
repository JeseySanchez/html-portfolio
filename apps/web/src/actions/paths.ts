'use server';
import { curriculumService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

function refresh(pathId?: string) {
  revalidatePath('/paths');
  revalidatePath('/home');
  if (pathId) revalidatePath(`/paths/${pathId}`);
}

export async function requestPathAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const f = formObject(form);
  let jobId: string;
  try {
    ({ jobId } = await curriculumService.requestPath(
      serviceContext(),
      user.id,
      { topic: f.topic ?? '', goalId: f.goalId ?? '', subjectId: f.subjectId ?? '', currentLevel: f.currentLevel ?? '', targetLevel: f.targetLevel ?? '', notes: f.notes ?? '' },
      f.requestKey ?? null,
    ));
  } catch (error) {
    return toErrorState(error);
  }
  refresh();
  redirect(`/paths/generating/${jobId}`);
}

export async function cancelGenerationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.cancelGeneration(serviceContext(), user.id, String(form.get('jobId') ?? ''));
  } catch (error) {
    return toErrorState(error);
  }
  refresh();
  return { status: 'success', message: 'Request cancelled' };
}

export async function updatePathTextAction(pathId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.updatePathText(serviceContext(), user.id, pathId, { title: form.get('title') ?? '', description: form.get('description') ?? '' });
  } catch (error) {
    return toErrorState(error);
  }
  refresh(pathId);
  return { status: 'success', message: 'Saved' };
}

function target(form: FormData) {
  const type = form.get('targetType') === 'module' ? ('module' as const) : ('lesson' as const);
  return { type, id: String(form.get('targetId') ?? '') };
}

export async function renameItemAction(pathId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.renameItem(serviceContext(), user.id, pathId, target(form), form.get('title') ?? '');
  } catch (error) {
    return toErrorState(error);
  }
  refresh(pathId);
  return { status: 'success', message: 'Renamed' };
}

/** Used by plain forms (move/remove); errors are reported via the path page's notice. */
export async function editDraftAction(pathId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const op = String(form.get('op') ?? '');
  const t = target(form);
  try {
    if (op === 'up' || op === 'down') await curriculumService.moveItem(serviceContext(), user.id, pathId, t, op === 'up' ? -1 : 1);
    else if (op === 'remove' && t.type === 'lesson') await curriculumService.removeLesson(serviceContext(), user.id, pathId, t.id);
    else if (op === 'remove' && t.type === 'module') await curriculumService.removeModule(serviceContext(), user.id, pathId, t.id);
    else return { status: 'error', message: 'Unknown change.' };
  } catch (error) {
    return toErrorState(error);
  }
  refresh(pathId);
  return { status: 'success' };
}

export async function acceptPathAction(pathId: string, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.acceptPath(serviceContext(), user.id, pathId);
  } catch (error) {
    return toErrorState(error);
  }
  refresh(pathId);
  return { status: 'success', message: 'Path started' };
}

export async function archivePathAction(pathId: string, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.archivePath(serviceContext(), user.id, pathId);
  } catch (error) {
    return toErrorState(error);
  }
  refresh(pathId);
  redirect('/paths');
}

export async function deletePathAction(pathId: string, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  try {
    await curriculumService.deletePath(serviceContext(), user.id, pathId);
  } catch (error) {
    return toErrorState(error);
  }
  refresh();
  redirect('/paths');
}
