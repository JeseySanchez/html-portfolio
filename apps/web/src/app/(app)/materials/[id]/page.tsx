import { ServiceError, studyMaterialService } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MaterialBody } from '@/components/research/material-body';
import type { MaterialView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Study material' };

export default async function MaterialPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  let view: MaterialView;
  try {
    view = await studyMaterialService.getMaterial(serviceContext(), user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <MaterialBody view={view} />;
}
