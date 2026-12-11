import { researchService } from '@lumen/core';
import type { Metadata } from 'next';
import { NotebookList } from '@/components/research/notebook-list';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Research' };

export default async function NotebooksPage() {
  const { user } = await requireOnboardedUser();
  const view = await researchService.listNotebooks(serviceContext(), user.id);
  return (
    <>
      <header className="max-w-[68ch]">
        <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Research</h1>
        <p className="mt-2 text-ink-muted">Your notebooks: the material you bring, kept together by topic.</p>
      </header>
      <div className="max-w-4xl">
        <NotebookList view={view} />
      </div>
    </>
  );
}
