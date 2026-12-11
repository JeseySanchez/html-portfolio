'use client';
import { formatBytes } from '@lumen/core/domain';
import { Badge, Button, Dialog, DialogClose, DialogContent, DialogTrigger, EmptyState, Field, Input, Notice, Spinner } from '@lumen/ui';
import { FileText, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { removeSourceAction, renameSourceAction, retrySourceAction } from '@/actions/research';
import type { SourceRowView } from '@/lib/research-types';
import { plural } from '@/lib/paths';
import { useFormAction } from '@/lib/use-form-action';

const WORKING = new Set(['uploading', 'pending', 'processing']);

function details(s: SourceRowView) {
  const bits = [s.kindLabel];
  if (s.pages) bits.push(plural(s.pages, 'page'));
  if (s.words) bits.push(`${s.words.toLocaleString('en')} words`);
  bits.push(formatBytes(s.bytes));
  return bits.join(', ');
}

function StatusLine({ s }: { s: SourceRowView }) {
  if (s.status === 'ready') {
    return s.emptyPages ? <p className="text-sm text-ink-muted">{plural(s.emptyPages, 'page')} had no text (probably images) and can’t be read here.</p> : null;
  }
  if (s.status === 'failed') return <p className="text-sm text-danger">{s.error ?? 'We couldn’t process this file.'}</p>;
  if (s.status === 'interrupted') return <p className="text-sm text-danger">The upload didn’t finish. Remove this source and add the file again.</p>;
  const label = s.status === 'uploading' ? 'Uploading' : s.status === 'pending' ? 'Waiting to be processed' : (s.stage ?? 'Processing');
  return (
    <p className="flex items-center gap-2 text-sm text-ink-muted">
      <Spinner className="size-3.5" />
      {label}
      {s.status === 'processing' && s.progress !== null ? ` (${s.progress}%)` : ''}
    </p>
  );
}

/**
 * The notebook's sources. While any is uploading or being processed, it polls for their status
 * (quickly at first, then more slowly) and stops once all are settled.
 */
export function SourceList({ notebookId, sources: initial }: { notebookId: string; sources: SourceRowView[] }) {
  const router = useRouter();
  const [polled, setPolled] = useState<{ from: SourceRowView[]; sources: SourceRowView[] } | null>(null);
  // Fresh server data (after an upload or action) replaces whatever the last poll said.
  const sources = polled && polled.from === initial ? polled.sources : initial;
  const working = sources.some((s) => WORKING.has(s.status));

  useEffect(() => {
    if (!working) return;
    let stopped = false;
    let delay = 1500;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/notebooks/${notebookId}/sources`, { cache: 'no-store' });
        if (res.ok) {
          const body = (await res.json()) as { sources: SourceRowView[] };
          if (stopped) return;
          setPolled({ from: initial, sources: body.sources });
          if (!body.sources.some((s) => WORKING.has(s.status))) {
            router.refresh(); // update counts and storage use around the list
            return;
          }
        }
      } catch {
        // Keep trying; the list shows the last known state.
      }
      delay = Math.min(10_000, delay * 1.3);
      if (!stopped) timer = setTimeout(poll, delay);
    };
    timer = setTimeout(poll, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [working, notebookId, initial, router]);

  if (sources.length === 0) {
    return (
      <EmptyState title="No sources yet" className="mt-4">
        Add a file or paste some text. Once it’s processed you can read it here, and later search it and ask questions about it.
      </EmptyState>
    );
  }

  return (
    <ul className="mt-4 divide-y divide-line border-y border-line">
      {sources.map((s) => (
        <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-muted" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {s.status === 'ready' ? (
                  <Link href={`/sources/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                    {s.title}
                  </Link>
                ) : (
                  <span className="font-medium">{s.title}</span>
                )}
                {s.status === 'failed' || s.status === 'interrupted' ? <Badge>Not added</Badge> : null}
              </div>
              <p className="text-sm text-ink-muted">{details(s)}</p>
              <StatusLine s={s} />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {s.status === 'failed' && <RetrySource notebookId={notebookId} sourceId={s.id} />}
            {s.status === 'ready' && <RenameSource notebookId={notebookId} source={s} />}
            {!['pending', 'processing'].includes(s.status) && <RemoveSource notebookId={notebookId} source={s} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function RetrySource({ notebookId, sourceId }: { notebookId: string; sourceId: string }) {
  const [state, onSubmit, pending] = useFormAction(retrySourceAction.bind(null, notebookId, sourceId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex items-center gap-2">
      {state.status === 'error' && <span className="text-sm text-danger">{state.message}</span>}
      <Button type="submit" variant="ghost" size="sm" pending={pending}>
        <RotateCcw aria-hidden className="size-4" /> Try again
      </Button>
    </form>
  );
}

function RenameSource({ notebookId, source }: { notebookId: string; source: SourceRowView }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(async (prev: Parameters<typeof renameSourceAction>[2], form: FormData) => {
    const next = await renameSourceAction(notebookId, source.id, prev, form);
    if (next.status === 'success') setOpen(false);
    return next;
  }, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Rename ${source.title}`}>
          <Pencil aria-hidden className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent title="Rename source">
        <form onSubmit={onSubmit} className="space-y-5">
          <Field label="Title" error={errors?.title?.[0]}>
            <Input name="title" required maxLength={200} defaultValue={source.title} autoComplete="off" />
          </Field>
          {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Rename
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RemoveSource({ notebookId, source, redirectAfter = false, label = false }: { notebookId: string; source: { id: string; title: string }; redirectAfter?: boolean; label?: boolean }) {
  const [state, onSubmit, pending] = useFormAction(removeSourceAction.bind(null, notebookId, source.id, redirectAfter), { status: 'idle' });
  return (
    <Dialog>
      <DialogTrigger asChild>
        {label ? (
          <Button variant="ghost" size="sm">
            <Trash2 aria-hidden className="size-4" /> Remove
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label={`Remove ${source.title}`}>
            <Trash2 aria-hidden className="size-4" />
          </Button>
        )}
      </DialogTrigger>
      <DialogContent title="Remove this source?" description={`“${source.title}” and its uploaded file are deleted from the notebook for good.`}>
        <form onSubmit={onSubmit} className="space-y-4">
          {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" pending={pending}>
              Remove source
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
