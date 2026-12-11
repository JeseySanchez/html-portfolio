import { formatBytes } from '@lumen/core/domain';
import { buttonVariants } from '@lumen/ui';
import { BookOpenText, Layers, MessageSquareText, Route } from 'lucide-react';
import Link from 'next/link';
import type { NotebookView, SearchResponse } from '@/lib/research-types';
import { DeleteNotebook, EditNotebook } from './notebook-controls';
import { NotebookSearchForm } from './notebook-search';
import { SearchResults } from './search-results';
import { SourceAdder } from './source-adder';
import { SourceList } from './source-list';

export interface NotebookSearchState {
  query: string;
  response: SearchResponse | null;
  error: string | null;
}

/** The notebook page (also shown by the design gallery). */
export function NotebookBody({ view, search }: { view: NotebookView; search?: NotebookSearchState }) {
  const { notebook, sources, limits, usedBytes } = view;
  const searchOff = sources.some((s) => s.status === 'ready') ? null : 'Searching starts once a source has finished processing.';
  const room = limits.sources - sources.length;
  const disabled = !view.uploadsEnabled
    ? 'Adding sources isn’t available right now: file storage isn’t set up on this server.'
    : room <= 0
      ? `This notebook has ${limits.sources} sources, the most it can hold. Remove one, or start another notebook.`
      : usedBytes >= limits.learnerBytes
        ? 'Your sources use all of your 1 GB of storage. Remove some to add more.'
        : null;
  return (
    <>
      <header className="max-w-[68ch]">
        <Link href="/notebooks" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          Research
        </Link>
        <h1 className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">{notebook.title}</h1>
        {notebook.description && <p className="mt-2 text-ink-muted">{notebook.description}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-1">
          {sources.length > 0 && (
            <Link href={`/notebooks/${notebook.id}/ask`} className={buttonVariants({ variant: 'primary', size: 'sm' })}>
              <MessageSquareText aria-hidden className="size-4" /> Ask your sources
            </Link>
          )}
          {sources.length > 0 && (
            <Link href={`/notebooks/${notebook.id}/materials`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <BookOpenText aria-hidden className="size-4" /> Study materials
            </Link>
          )}
          {sources.length > 0 && (
            <Link href={`/notebooks/${notebook.id}/practice`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Layers aria-hidden className="size-4" /> Cards and quizzes
            </Link>
          )}
          {sources.length > 0 && (
            <Link href={`/notebooks/${notebook.id}/course`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Route aria-hidden className="size-4" /> Make a course
            </Link>
          )}
          <EditNotebook notebook={notebook} />
          <DeleteNotebook notebook={{ id: notebook.id, title: notebook.title, sourceCount: sources.length }} />
        </div>
      </header>
      {sources.length > 0 && <NotebookSearchForm query={search?.query ?? ''} disabled={searchOff} />}
      {search && (search.response || search.error) && <SearchResults response={search.response} error={search.error} />}
      <div className="grid max-w-5xl items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="sources-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="sources-heading" className="text-lg font-semibold">
              Sources
            </h2>
            <p className="text-sm text-ink-muted">
              {sources.length} of {limits.sources}. Your storage: {formatBytes(usedBytes)} of {formatBytes(limits.learnerBytes)}.
            </p>
          </div>
          <SourceList notebookId={notebook.id} sources={sources} />
        </section>
        <aside className="space-y-4 lg:sticky lg:top-6">
          <SourceAdder notebookId={notebook.id} room={room} disabled={disabled} />
          <p className="text-sm text-ink-muted">
            Lumen reads the text in your files. Scanned PDFs (pages that are pictures) have no text to read; export them with text, or paste the text instead.
          </p>
        </aside>
      </div>
    </>
  );
}
