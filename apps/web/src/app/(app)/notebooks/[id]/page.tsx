import { researchService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NotebookBody } from '@/components/research/notebook-body';
import type { NotebookView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Notebook' };

export default async function NotebookPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  let view: NotebookView;
  try {
    view = await researchService.getNotebook(serviceContext(), user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <NotebookBody view={view} />;
}
