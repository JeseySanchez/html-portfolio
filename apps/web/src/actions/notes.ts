'use server';
import { notesService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

function refresh(lessonId: string) {
  revalidatePath(`/lessons/${lessonId}`);
  revalidatePath('/notes');
}

export async function createNoteAction(lessonId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await notesService.createNote(serviceContext(), user.id, lessonId, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  refresh(lessonId);
  return { status: 'success', message: 'Note saved' };
}

export async function updateNoteAction(noteId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const row = await notesService.updateNote(serviceContext(), user.id, noteId, formObject(form));
    refresh(row.lesson_id);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success', message: 'Note saved' };
}

export async function deleteNoteAction(noteId: string, _prev: ActionState, _form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const row = await notesService.deleteNote(serviceContext(), user.id, noteId);
    refresh(row.lesson_id);
  } catch (error) {
    return toErrorState(error);
  }
  return { status: 'success', message: 'Note deleted' };
}

/** intent "add" bookmarks the lesson at the given section; "remove" removes the bookmark. */
export async function bookmarkAction(lessonId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const { intent, ...section } = formObject(form);
  try {
    if (intent === 'remove') await notesService.removeBookmark(serviceContext(), user.id, lessonId);
    else await notesService.setBookmark(serviceContext(), user.id, lessonId, section);
  } catch (error) {
    return toErrorState(error);
  }
  refresh(lessonId);
  return { status: 'success', message: intent === 'remove' ? 'Bookmark removed' : 'Bookmarked' };
}
