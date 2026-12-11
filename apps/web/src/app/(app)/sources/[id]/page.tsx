import { researchService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SourceBody } from '@/components/research/source-body';
import type { ReaderView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Source' };

export default async function SourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  const query = await searchParams;
  let view: ReaderView;
  try {
    view = await researchService.getReader(serviceContext(), user.id, id, query);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <SourceBody view={view} />;
}
