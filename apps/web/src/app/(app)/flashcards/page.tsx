import { flashcardsService } from '@lumen/core';
import type { Metadata } from 'next';
import { DecksOverview } from '@/components/flashcards/decks';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Flashcards' };

export default async function FlashcardsPage() {
  const { user } = await requireOnboardedUser();
  const ctx = serviceContext();
  const view = await flashcardsService.getDecks(ctx, user.id);
  return (
    <>
      <header className="max-w-[68ch]">
        <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Flashcards</h1>
        <p className="mt-2 text-ink-muted">Each card comes back just before you’re likely to forget it. A few minutes a day keeps what you’ve learned.</p>
      </header>
      <div className="max-w-[68ch]">
        <DecksOverview view={view} now={ctx.now().getTime()} />
      </div>
    </>
  );
}
