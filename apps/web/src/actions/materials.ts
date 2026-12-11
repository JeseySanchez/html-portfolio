'use server';
import { studyMaterialService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

const listPath = (notebookId: string) => `/notebooks/${notebookId}/materials`;

/** Makes a study material and opens it, where it is written while the learner watches. */
export async function requestMaterialAction(notebookId: string, input: { kind: string; sourceIds: string[]; focus: string }): Promise<ActionState> {
  const user = await requireUser();
  let id: string;
  try {
    ({ id } = await studyMaterialService.requestMaterial(serviceContext(), user.id, notebookId, input));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(listPath(notebookId));
  redirect(`/materials/${id}`);
}

export async function retryMaterialAction(materialId: string): Promise<ActionState> {
  const user = await requireUser();
  try {
    await studyMaterialService.retryMaterial(serviceContext(), user.id, materialId);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success' };
}

export async function updateMaterialAction(materialId: string, input: { title: string; content: string }): Promise<ActionState> {
  const user = await requireUser();
  try {
    await studyMaterialService.updateMaterial(serviceContext(), user.id, materialId, input);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/materials/${materialId}`);
  return { status: 'success', message: 'Saved' };
}

export async function deleteMaterialAction(materialId: string): Promise<ActionState> {
  const user = await requireUser();
  let notebookId: string;
  try {
    ({ notebookId } = await studyMaterialService.deleteMaterial(serviceContext(), user.id, materialId));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(listPath(notebookId));
  redirect(listPath(notebookId));
}
