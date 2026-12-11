import { ServiceError, notebookCoursesService } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CourseBody } from '@/components/research/course-body';
import type { CoursePanelView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Course from your sources' };

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  const ctx = serviceContext();
  let view: CoursePanelView;
  try {
    view = await notebookCoursesService.getCoursePanel(ctx, user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <CourseBody view={view} />;
}
