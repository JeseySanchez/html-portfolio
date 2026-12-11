import { formatBytes } from '@lumen/core/domain';
import { Button, Notice } from '@lumen/ui';
import { Download } from 'lucide-react';
import Link from 'next/link';
import type { ReaderView } from '@/lib/research-types';
import { plural } from '@/lib/paths';
import { RemoveSource } from './source-list';
import { SourceOutline, SourceReader } from './source-reader';

/** The source page (also shown by the design gallery). */
export function SourceBody({ view, downloads = true }: { view: ReaderView; downloads?: boolean }) {
  const { source, notebook } = view;
  const facts = [source.kindLabel, source.pages ? plural(source.pages, 'page') : null, source.words ? `${source.words.toLocaleString('en')} words` : null, formatBytes(source.bytes)].filter(Boolean).join(', ');
  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${notebook.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {notebook.title}
        </Link>
        <h1 className="mt-1 text-[clamp(1.6rem,3vw,2.25rem)] font-semibold leading-tight tracking-[-0.02em]">{source.title}</h1>
        <p className="mt-2 text-sm text-ink-muted">{facts}.</p>
        <div className="mt-3 flex flex-wrap gap-1">
          {downloads && (
            <Button asChild variant="ghost" size="sm">
              <a href={`/api/sources/${source.id}/download`}>
                <Download aria-hidden className="size-4" /> {source.fileName ? 'Download original' : 'Download text'}
              </a>
            </Button>
          )}
          <RemoveSource notebookId={notebook.id} source={source} redirectAfter label />
        </div>
      </header>
      {!view.ready ? (
        <Notice className="max-w-[68ch]" title="Not ready to read">
          {source.status === 'failed' ? 'This source couldn’t be processed. Go back to the notebook to see why, or to try again.' : 'This source is still being processed. It will open here when it’s ready.'}
        </Notice>
      ) : view.parts === 0 ? (
        <Notice className="max-w-[68ch]">We found no text in this source.</Notice>
      ) : (
        <div className="grid max-w-5xl items-start gap-10 lg:grid-cols-[minmax(0,68ch)_14rem]">
          <SourceReader view={view} />
          <aside className="lg:sticky lg:top-6">
            <SourceOutline view={view} />
          </aside>
        </div>
      )}
    </>
  );
}
