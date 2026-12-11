'use server';
import { researchService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

const notebookPath = (id: string) => `/notebooks/${id}`;

export async function createNotebookAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let id: string;
  try {
    ({ id } = await researchService.createNotebook(serviceContext(), user.id, formObject(form)));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/notebooks');
  redirect(notebookPath(id));
}

export async function updateNotebookAction(notebookId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.updateNotebook(serviceContext(), user.id, notebookId, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  revalidatePath('/notebooks');
  return { status: 'success', message: 'Notebook saved' };
}

export async function deleteNotebookAction(notebookId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.deleteNotebook(serviceContext(), user.id, notebookId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/notebooks');
  redirect('/notebooks');
}

/** Step 1 of an upload: returns where the browser sends the file. */
export async function startUploadAction(notebookId: string, file: { fileName: string; bytes: number }): Promise<ActionState<{ sourceId: string; uploadUrl: string; contentType: string }>> {
  const user = await requireUser();
  try {
    const data = await researchService.startUpload(serviceContext(), user.id, notebookId, file);
    return { status: 'success', data };
  } catch (error) {
    return toErrorState(error);
  }
}

/** Step 2: the file has been sent; queue it for processing. */
export async function finishUploadAction(notebookId: string, sourceId: string): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.finishUpload(serviceContext(), user.id, sourceId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  return { status: 'success' };
}

export async function addPastedTextAction(notebookId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.addPastedText(serviceContext(), user.id, notebookId, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  return { status: 'success', message: 'Text added' };
}

export async function retrySourceAction(notebookId: string, sourceId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.retrySource(serviceContext(), user.id, sourceId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  return { status: 'success', message: 'Trying again' };
}

export async function renameSourceAction(notebookId: string, sourceId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.renameSource(serviceContext(), user.id, sourceId, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  revalidatePath(`/sources/${sourceId}`);
  return { status: 'success', message: 'Source renamed' };
}

export async function removeSourceAction(notebookId: string, sourceId: string, redirectAfter: boolean, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await researchService.removeSource(serviceContext(), user.id, sourceId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(notebookPath(notebookId));
  revalidatePath('/notebooks');
  if (redirectAfter) redirect(notebookPath(notebookId));
  return { status: 'success', message: 'Source removed' };
}
