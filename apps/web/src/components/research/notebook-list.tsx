import { EmptyState } from '@lumen/ui';
import { formatBytes } from '@lumen/core/domain';
import { NotebookPen } from 'lucide-react';
import Link from 'next/link';
import type { NotebooksView } from '@/lib/research-types';
import { plural } from '@/lib/paths';
import { formatShortDate } from '@/lib/time';
import { CreateNotebook } from './notebook-controls';

/** The Research page body: the learner's notebooks, most recently changed first. */
export function NotebookList({ view }: { view: NotebooksView }) {
  if (view.notebooks.length === 0) {
    return (
      <EmptyState className="mt-8" title="No notebooks yet" action={<CreateNotebook />}>
        Make a notebook for a topic you’re studying, then add your own material: PDFs, Word documents, text and Markdown files, or pasted text. You can read
        everything here, and later search it and ask questions about it.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{plural(view.notebooks.length, 'notebook')}</p>
        {view.notebooks.length < view.limit && <CreateNotebook variant="secondary" />}
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {view.notebooks.map((n) => (
          <li key={n.id}>
            <Link
              href={`/notebooks/${n.id}`}
              className="group flex h-full flex-col rounded-panel border border-line bg-surface p-5 transition-colors hover:border-ink-subtle focus-visible:outline-focus"
            >
              <span className="flex items-start gap-3">
                <NotebookPen aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
                <span className="min-w-0">
                  <span className="block font-semibold underline-offset-4 group-hover:underline">{n.title}</span>
                  {n.description && <span className="mt-1 line-clamp-2 block text-sm text-ink-muted">{n.description}</span>}
                </span>
              </span>
              <span className="mt-auto pt-4 text-sm text-ink-muted">
                {n.sourceCount === 0 ? 'No sources yet' : `${plural(n.sourceCount, 'source')}, ${formatBytes(n.bytes)}`}. Changed {formatShortDate(n.updatedAt)}.
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
