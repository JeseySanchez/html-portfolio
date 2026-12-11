'use client';
import { ACCEPT_ATTRIBUTE, RESEARCH, formatBytes, kindFromFileName } from '@lumen/core/domain';
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Field, Input, Notice, Textarea, cn } from '@lumen/ui';
import { ClipboardPaste, Upload, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type DragEvent } from 'react';
import { addPastedTextAction, finishUploadAction, startUploadAction } from '@/actions/research';
import { useFormAction } from '@/lib/use-form-action';

interface Pending {
  key: string;
  name: string;
  bytes: number;
  /** 0–100 while sending; null before it starts. */
  sent: number | null;
  state: 'waiting' | 'sending' | 'done' | 'error';
  error?: string;
}

/** Sends the file straight to storage with a progress callback (fetch has no upload progress). */
function sendFile(url: string, file: File, contentType: string, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', contentType);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(file);
  });
}

/** Checks a file before asking the server, so obvious problems show at once. */
function precheck(file: File): string | null {
  if (!kindFromFileName(file.name)) return 'Lumen reads PDF, Word (.docx), text and Markdown files.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > RESEARCH.maxFileBytes) return 'Larger than 25 MB. Split it into smaller files.';
  return null;
}

/** Adds files (picked or dropped) and pasted text to a notebook. */
export function SourceAdder({ notebookId, room, disabled }: { notebookId: string; room: number; disabled?: string | null }) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const busy = queue.some((q) => q.state === 'waiting' || q.state === 'sending');

  const update = (key: string, patch: Partial<Pending>) => setQueue((q) => q.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  async function addFiles(list: FileList | File[]) {
    const files = [...list];
    if (files.length === 0) return;
    const items: Pending[] = files.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, bytes: f.size, sent: null, state: 'waiting' }));
    const allowed = Math.max(0, room - queue.filter((q) => q.state !== 'error').length);
    setQueue((q) => [...q.filter((p) => p.state !== 'done'), ...items]);
    for (const [i, file] of files.entries()) {
      const item = items[i]!;
      if (i >= allowed) {
        update(item.key, { state: 'error', error: 'This notebook is full.' });
        continue;
      }
      const problem = precheck(file);
      if (problem) {
        update(item.key, { state: 'error', error: problem });
        continue;
      }
      update(item.key, { state: 'sending', sent: 0 });
      const started = await startUploadAction(notebookId, { fileName: file.name, bytes: file.size });
      if (started.status !== 'success' || !started.data) {
        update(item.key, { state: 'error', error: started.status === 'error' ? started.message : 'Couldn’t start the upload.' });
        continue;
      }
      try {
        await sendFile(started.data.uploadUrl, file, started.data.contentType, (sent) => update(item.key, { sent }));
      } catch {
        update(item.key, { state: 'error', error: 'The upload was interrupted. Check your connection and try again.' });
        continue;
      }
      const finished = await finishUploadAction(notebookId, started.data.sourceId);
      update(item.key, finished.status === 'error' ? { state: 'error', error: finished.message } : { state: 'done', sent: 100 });
      router.refresh();
    }
    if (input.current) input.current.value = '';
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) void addFiles(e.dataTransfer.files);
  };

  return (
    <section aria-labelledby="add-sources" className="rounded-panel border border-line bg-surface p-5">
      <h2 id="add-sources" className="font-semibold">
        Add sources
      </h2>
      {disabled ? (
        <p className="mt-2 text-sm text-ink-muted">{disabled}</p>
      ) : (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn('mt-3 rounded-control border border-dashed border-line px-4 py-6 text-center transition-colors', dragging && 'border-accent bg-accent-soft')}
          >
            <Upload aria-hidden className="mx-auto size-5 text-ink-muted" />
            <p className="mt-2 text-sm">
              Drop files here, or{' '}
              <label htmlFor={inputId} className="cursor-pointer font-medium text-accent underline underline-offset-4">
                choose files
              </label>
            </p>
            <p className="mt-1 text-xs text-ink-muted">PDF, Word (.docx), text or Markdown. Up to 25 MB and {RESEARCH.maxPages} pages each.</p>
            <input
              ref={input}
              id={inputId}
              type="file"
              multiple
              accept={ACCEPT_ATTRIBUTE}
              disabled={busy}
              className="sr-only"
              onChange={(e) => e.target.files && void addFiles(e.target.files)}
            />
          </div>
          <div className="mt-3">
            <PasteText notebookId={notebookId} />
          </div>
        </>
      )}
      {queue.length > 0 && (
        <ul aria-label="Uploads" className="mt-4 space-y-2" aria-live="polite">
          {queue.map((q) => (
            <li key={q.key} className="text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">{q.name}</span>
                <span className="shrink-0 text-ink-muted">
                  {q.state === 'sending' ? `${q.sent ?? 0}%` : q.state === 'done' ? 'Sent' : q.state === 'waiting' ? 'Waiting' : formatBytes(q.bytes)}
                </span>
              </div>
              {q.state === 'sending' && (
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label={`Uploading ${q.name}`} aria-valuenow={q.sent ?? 0} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${q.sent ?? 0}%` }} />
                </div>
              )}
              {q.state === 'error' && (
                <p className="mt-0.5 flex items-start justify-between gap-2 text-danger">
                  <span>{q.error}</span>
                  <button type="button" className="shrink-0 rounded-control text-ink-muted hover:text-ink focus-visible:outline-focus" onClick={() => setQueue((all) => all.filter((p) => p.key !== q.key))}>
                    <X aria-hidden className="size-4" />
                    <span className="sr-only">Dismiss</span>
                  </button>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PasteText({ notebookId }: { notebookId: string }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(async (prev: Parameters<typeof addPastedTextAction>[1], form: FormData) => {
    const next = await addPastedTextAction(notebookId, prev, form);
    if (next.status === 'success') setOpen(false);
    return next;
  }, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <ClipboardPaste aria-hidden className="size-4" /> Paste text
        </Button>
      </DialogTrigger>
      <DialogContent title="Paste text" description="Add notes, an article or a transcript as a source." className="w-[min(40rem,calc(100vw-2rem))]">
        <form onSubmit={onSubmit} className="space-y-5">
          <Field label="Title" error={errors?.title?.[0]}>
            <Input name="title" required maxLength={200} autoComplete="off" />
          </Field>
          <Field label="Text" hint={`Up to ${RESEARCH.maxPastedChars.toLocaleString('en')} characters.`} error={errors?.text?.[0]}>
            <Textarea name="text" required rows={10} />
          </Field>
          {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Add text
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
