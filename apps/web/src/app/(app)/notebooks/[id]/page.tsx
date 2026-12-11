import { researchService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NotebookBody, type NotebookSearchState } from '@/components/research/notebook-body';
import type { NotebookView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Notebook' };

export default async function NotebookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? '';
  let view: NotebookView;
  try {
    view = await researchService.getNotebook(serviceContext(), user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  let search: NotebookSearchState | undefined;
  if (q) {
    search = { query: q, response: null, error: null };
    try {
      search.response = await researchService.searchNotebook(serviceContext(), user.id, id, q);
    } catch (error) {
      if (!(error instanceof ServiceError) || error.code === 'not_found') throw error;
      search.error = error.fieldErrors?.q?.[0] ?? error.message;
    }
  }
  return <NotebookBody view={view} search={search} />;
}
