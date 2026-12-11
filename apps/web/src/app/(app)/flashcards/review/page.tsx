import 'katex/dist/katex.min.css';
import { flashcardsService, ServiceError } from '@lumen/core';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReviewSession } from '@/components/flashcards/review-session';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Review flashcards' };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user } = await requireOnboardedUser();
  const query = await searchParams;
  const pathId = one(query.path);
  const notebookId = pathId ? undefined : one(query.notebook);
  const ctx = serviceContext();
  let session;
  try {
    session = await flashcardsService.getReviewSession(ctx, user.id, { pathId, notebookId });
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  const now = ctx.now().getTime();
  return (
    <>
      <Link
        href={session.path ? `/flashcards/${session.path.id}` : session.notebook ? `/notebooks/${session.notebook.id}/practice` : '/flashcards'}
        className="inline-flex items-center gap-1 text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <ChevronLeft aria-hidden className="size-4" />
        {session.path ? session.path.title : session.notebook ? session.notebook.title : 'Flashcards'}
      </Link>
      <h1 className="sr-only">Review flashcards{session.path ? `: ${session.path.title}` : session.notebook ? `: ${session.notebook.title}` : ''}</h1>
      <div className="mt-4">
        {/* A fresh batch (after "Keep going") remounts the session. */}
        <ReviewSession key={now} session={session} now={now} />
      </div>
    </>
  );
}
