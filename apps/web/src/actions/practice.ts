'use server';
import { sourcePracticeService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

/** Starts writing a card set or a quiz from a notebook's sources. The practice page shows its progress. */
export async function requestPracticeAction(notebookId: string, input: { kind: string; sourceIds: string[]; focus: string }): Promise<ActionState> {
  const user = await requireUser();
  try {
    await sourcePracticeService.requestPractice(serviceContext(), user.id, notebookId, input);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/notebooks/${notebookId}/practice`);
  return { status: 'success', message: input.kind === 'quiz' ? 'Writing your quiz' : 'Writing your cards' };
}
