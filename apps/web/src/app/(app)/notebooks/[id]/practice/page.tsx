import 'katex/dist/katex.min.css';
import { ServiceError, sourcePracticeService } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PracticeBody } from '@/components/research/practice-body';
import type { PracticePanelView } from '@/lib/research-types';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Cards and quizzes' };

export default async function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireOnboardedUser();
  const { id } = await params;
  const ctx = serviceContext();
  let view: PracticePanelView;
  try {
    view = await sourcePracticeService.getPracticePanel(ctx, user.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return <PracticeBody view={view} now={ctx.now().getTime()} />;
}
