import Link from 'next/link';
import type { ResearchConversationView } from '@/lib/research-types';
import { AskPanel } from './ask-panel';

/** The Ask page for a notebook (also shown by the design gallery). */
export function AskBody({ view }: { view: ResearchConversationView }) {
  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${view.notebook.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {view.notebook.title}
        </Link>
        <h1 className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Ask your sources</h1>
        <p className="mt-2 text-ink-muted">Every answer is drawn from this notebook’s sources and cites the sentences it relies on.</p>
      </header>
      <AskPanel notebookId={view.notebook.id} initial={view} />
    </>
  );
}
