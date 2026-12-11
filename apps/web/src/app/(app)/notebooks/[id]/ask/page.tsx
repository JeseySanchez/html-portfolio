import { researchAnswerService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AskBody } from '@/components/research/ask-body';
import type { ResearchConversationView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Ask your sources' };

export default async function AskPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  let view: ResearchConversationView;
  try {
    view = await researchAnswerService.getConversation(serviceContext(), user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <AskBody view={view} />;
}
