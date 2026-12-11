import { ServiceError, studyMaterialService } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MaterialsBody } from '@/components/research/materials-body';
import type { MaterialsPanelView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Study materials' };

export default async function MaterialsPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  let view: MaterialsPanelView;
  try {
    view = await studyMaterialService.getMaterialsPanel(serviceContext(), user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <MaterialsBody view={view} />;
}
