'use server';
import { flashcardsService, ServiceError, type ReviewCardView } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

function refresh(lessonId?: string | null, notebookId?: string | null) {
  if (lessonId) revalidatePath(`/lessons/${lessonId}`);
  if (notebookId) revalidatePath(`/notebooks/${notebookId}/practice`);
  revalidatePath('/flashcards', 'layout');
}

/** Asks the AI for a set of cards from a lesson. The lesson page shows its progress. */
export async function requestFlashcardsAction(lessonId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await flashcardsService.requestFlashcards(serviceContext(), user.id, lessonId);
  } catch (error) {
    return toErrorState(error);
  }
  refresh(lessonId);
  return { status: 'success', message: 'Writing your cards' };
}

export async function createCardAction(lessonId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await flashcardsService.createCard(serviceContext(), user.id, lessonId, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  refresh(lessonId);
  return { status: 'success', message: 'Card added' };
}

export async function updateCardAction(cardId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const fields = formObject(form);
  const input = 'suspended' in fields ? { suspended: fields.suspended === 'true' } : fields;
  try {
    const row = await flashcardsService.updateCard(serviceContext(), user.id, cardId, input);
    refresh(row.lesson_id, row.notebook_id);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success', message: 'suspended' in input ? (input.suspended ? 'Card suspended' : 'Card back in reviews') : 'Card saved' };
}

export async function deleteCardAction(cardId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const row = await flashcardsService.deleteCard(serviceContext(), user.id, cardId);
    refresh(row.lesson_id, row.notebook_id);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success', message: 'Card deleted' };
}

export type ReviewResult = { ok: true; requeue: ReviewCardView | null; dueAt: Date } | { ok: false; message: string; skip: boolean };

/** Records one rating during a review session. Called directly from the session, not a form. */
export async function reviewCardAction(input: { cardId: string; rating: 1 | 2 | 3 | 4; version: number; durationMs: number | null }): Promise<ReviewResult> {
  const user = await requireUser();
  try {
    const result = await flashcardsService.reviewCard(serviceContext(), user.id, input);
    return { ok: true, requeue: result.requeue, dueAt: result.dueAt };
  } catch (error) {
    if (error instanceof ServiceError) return { ok: false, message: error.message, skip: error.code === 'conflict' || error.code === 'not_found' };
    const state = toErrorState(error);
    return { ok: false, message: state.status === 'error' ? state.message : 'Your rating wasn’t saved. Please try again.', skip: false };
  }
}
