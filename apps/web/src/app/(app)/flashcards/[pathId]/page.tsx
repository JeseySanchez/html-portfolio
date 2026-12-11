import 'katex/dist/katex.min.css';
import { flashcardsService, ServiceError } from '@lumen/core';
import { Button } from '@lumen/ui';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DeckCards } from '@/components/flashcards/decks';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(pathId: string) {
  const { user } = await requireOnboardedUser();
  const ctx = serviceContext();
  try {
    return { view: await flashcardsService.getDeck(ctx, user.id, pathId), now: ctx.now().getTime() };
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ pathId: string }> }): Promise<Metadata> {
  const { view } = await load((await params).pathId);
  return { title: `Flashcards: ${view.path.title}` };
}

export default async function DeckPage({ params }: { params: Promise<{ pathId: string }> }) {
  const { view, now } = await load((await params).pathId);
  const { counts } = view;
  return (
    <>
      <Link href="/flashcards" className="inline-flex items-center gap-1 text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
        <ChevronLeft aria-hidden className="size-4" />
        Flashcards
      </Link>
      <header className="mt-3 flex max-w-[68ch] flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">{view.path.title}</h1>
          <p className="mt-2 text-ink-muted">
            {counts.total} {counts.total === 1 ? 'card' : 'cards'}: {counts.due} due, {counts.newCards} new{counts.suspended > 0 ? `, ${counts.suspended} suspended` : ''}.
          </p>
        </div>
        {counts.due + counts.newCards > 0 && (
          <Button asChild>
            <Link href={`/flashcards/review?path=${view.path.id}`}>Review</Link>
          </Button>
        )}
      </header>
      <div className="max-w-[68ch]">
        <DeckCards view={view} now={now} />
      </div>
    </>
  );
}
