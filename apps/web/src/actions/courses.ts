'use server';
import { notebookCoursesService } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

/** Starts designing a course from a notebook's sources, then follows it on the path progress page. */
export async function requestCourseAction(notebookId: string, input: { sourceIds: string[]; currentLevel: string; targetLevel: string; focus: string }): Promise<ActionState> {
  const user = await requireUser();
  let jobId: string;
  try {
    ({ jobId } = await notebookCoursesService.requestCourse(serviceContext(), user.id, notebookId, input));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath(`/notebooks/${notebookId}/course`);
  revalidatePath('/paths');
  redirect(`/paths/generating/${jobId}`);
}
