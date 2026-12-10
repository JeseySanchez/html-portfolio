import 'katex/dist/katex.min.css';
import { notesService } from '@lumen/core';
import type { Metadata } from 'next';
import { NotesList } from '@/components/notes/notes-list';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Notes' };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function NotesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user } = await requireOnboardedUser();
  const params = await searchParams;
  const view = await notesService.listNotes(serviceContext(), user.id, { query: one(params.q), pathId: one(params.path), cursor: one(params.after) });
  return (
    <>
      <header className="max-w-[68ch]">
        <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Notes</h1>
        <p className="mt-2 text-ink-muted">Everything you’ve written down and bookmarked in your lessons.</p>
      </header>
      <div className="max-w-[68ch]">
        <NotesList view={view} />
      </div>
    </>
  );
}
