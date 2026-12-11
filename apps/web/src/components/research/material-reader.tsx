'use client';
import { MATERIALS } from '@lumen/core/domain';
import { Button, cn, Dialog, DialogClose, DialogContent, Field, Input, Notice, Spinner, Textarea } from '@lumen/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { deleteMaterialAction, retryMaterialAction, updateMaterialAction } from '@/actions/materials';
import type { ActionState } from '@/lib/action-state-types';
import { CitedMarkdown } from '@/lib/markdown/cited-markdown';
import { LiveMarkdown } from '@/lib/markdown/live-markdown';
import type { MaterialLive, MaterialView } from '@/lib/research-types';
import { SourcesList } from './citation-sources';

const POLL_MS = 1500;

/** While a material is written: progress and the text so far, then a refresh into the finished page. */
function Writing({ materialId, initial }: { materialId: string; initial: MaterialLive }) {
  const router = useRouter();
  const [live, setLive] = useState<MaterialLive>(initial);
  const [lost, setLost] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retrying, startRetry] = useTransition();
  const active = live.state === 'queued' || live.state === 'writing';

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/materials/${materialId}/live`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as MaterialLive;
        if (stopped) return;
        failures = 0;
        setLost(false);
        setLive(next);
        if (next.state === 'ready') return router.refresh();
        if (next.state === 'failed') return;
      } catch {
        if (++failures >= 3) setLost(true);
      }
      if (!stopped) timer = setTimeout(poll, failures ? Math.min(10_000, POLL_MS * 2 ** failures) : POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, materialId, router]);

  const retry = () =>
    startRetry(async () => {
      setRetryError(null);
      const result: ActionState = await retryMaterialAction(materialId);
      if (result.status === 'error') setRetryError(result.message);
      else setLive({ state: 'queued' });
    });

  if (live.state === 'failed') {
    return (
      <Notice tone="error" title="This material couldn’t be made">
        <p>{retryError ?? live.message}</p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={retry} pending={retrying}>
          Try again
        </Button>
      </Notice>
    );
  }
  const progress = live.state === 'writing' ? live.progress : 2;
  const stage = live.state === 'writing' ? (live.stage ?? 'Writing') : 'Waiting to start';
  return (
    <div aria-busy="true" className="space-y-5">
      <div className="max-w-md">
        <div className="flex items-center gap-2 text-sm text-ink-muted" role="status">
          <Spinner className="size-3.5" /> {stage}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${progress}%` }} />
        </div>
        <p className="mt-2 text-sm text-ink-muted">{lost ? 'Lost touch with the server. Still trying…' : 'You can leave this page; it keeps going. Citations are added when it’s finished.'}</p>
      </div>
      {live.state === 'writing' && live.content && (
        <div className="lm-lesson text-ink-muted">
          <LiveMarkdown markdown={live.content} />
        </div>
      )}
    </div>
  );
}

function Editor({ view, onDone }: { view: MaterialView; onDone: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(view.material.title);
  const [content, setContent] = useState(view.material.content);
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [pending, start] = useTransition();
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const save = () =>
    start(async () => {
      const result = await updateMaterialAction(view.material.id, { title, content });
      setState(result);
      if (result.status === 'success') {
        router.refresh();
        onDone();
      }
    });
  return (
    <form
      className="max-w-3xl space-y-5"
      aria-label="Edit study material"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Title" error={errors?.title?.[0]}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={MATERIALS.titleMaxChars} required />
      </Field>
      <Field label="Text" hint="Markdown. Numbers in double brackets, like [[2]], are citations: keep them after the text they support, or delete them." error={errors?.content?.[0]}>
        <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={22} className="font-mono text-sm leading-relaxed" />
      </Field>
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" pending={pending}>
          Save changes
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function DeleteMaterial({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden className="size-4" /> Delete
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Delete this study material?" description={`“${title}” and its citations are deleted. Your sources stay.`}>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep it</Button>
            </DialogClose>
            <Button
              variant="danger"
              pending={pending}
              onClick={() =>
                start(async () => {
                  const result = await deleteMaterialAction(id);
                  if (result?.status === 'error') setError(result.message);
                })
              }
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A study material: read it with its citations, edit it, or watch it being written. */
export function MaterialReader({ view }: { view: MaterialView }) {
  const [editing, setEditing] = useState(false);
  const { material, citations } = view;
  if (view.live.state !== 'ready') {
    return (
      <>
        <Writing materialId={material.id} initial={view.live} />
        <div className="mt-6">
          <DeleteMaterial id={material.id} title={material.title} />
        </div>
      </>
    );
  }
  if (editing) return <Editor view={view} onDone={() => setEditing(false)} />;
  return (
    <>
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          <Pencil aria-hidden className="size-4" /> Edit
        </Button>
        <DeleteMaterial id={material.id} title={material.title} />
      </div>
      <article aria-labelledby="material-title" className={cn('lm-lesson', material.kind === 'mind_map' && 'lm-mindmap')}>
        <CitedMarkdown markdown={material.content} citations={citations} streaming={false} />
      </article>
      {(material.dropped > 0 || material.removedSources > 0) && (
        <div className="max-w-[68ch] space-y-1 text-sm text-ink-muted">
          {material.dropped > 0 && (
            <p>
              {material.dropped === 1 ? '1 citation was' : `${material.dropped} citations were`} removed because {material.dropped === 1 ? 'it' : 'they'} didn’t match the text of your sources. Points marked ? aren’t confirmed.
            </p>
          )}
          {material.removedSources > 0 && <p>{material.removedSources === 1 ? 'One source it was made from has' : `${material.removedSources} sources it was made from have`} since been removed from the notebook.</p>}
        </div>
      )}
      <SourcesList citations={citations} id="material-sources" heading="h2" className="max-w-[68ch] border-t border-line pt-4" />
    </>
  );
}
