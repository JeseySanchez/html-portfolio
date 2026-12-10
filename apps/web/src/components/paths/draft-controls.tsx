'use client';
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Field, Input, Notice, Textarea } from '@lumen/ui';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useActionState, useEffect, useRef, useState } from 'react';
import {
  acceptPathAction,
  archivePathAction,
  deletePathAction,
  editDraftAction,
  renameItemAction,
  updatePathTextAction,
} from '@/actions/paths';
import { useFormAction } from '@/lib/use-form-action';

/** Rename / move / remove controls for one module or lesson in a draft path. */
export function ItemControls({
  pathId,
  type,
  id,
  title,
  isFirst,
  isLast,
}: {
  pathId: string;
  type: 'module' | 'lesson';
  id: string;
  title: string;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [renaming, setRenaming] = useState(false);
  const [state, action, pending] = useActionState(editDraftAction.bind(null, pathId), { status: 'idle' });
  const noun = type === 'module' ? 'module' : 'lesson';

  if (renaming) return <RenameForm pathId={pathId} type={type} id={id} title={title} onDone={() => setRenaming(false)} />;

  return (
    <div className="flex flex-col items-end gap-1">
      <form action={action} className="flex items-center gap-0.5" aria-busy={pending || undefined}>
        <input type="hidden" name="targetType" value={type} />
        <input type="hidden" name="targetId" value={id} />
        <Button type="button" variant="ghost" size="icon" onClick={() => setRenaming(true)} aria-label={`Rename ${noun}: ${title}`} title="Rename">
          <Pencil className="size-4" aria-hidden />
        </Button>
        <Button type="submit" name="op" value="up" variant="ghost" size="icon" disabled={isFirst || pending} aria-label={`Move ${noun} up: ${title}`} title="Move up">
          <ArrowUp className="size-4" aria-hidden />
        </Button>
        <Button type="submit" name="op" value="down" variant="ghost" size="icon" disabled={isLast || pending} aria-label={`Move ${noun} down: ${title}`} title="Move down">
          <ArrowDown className="size-4" aria-hidden />
        </Button>
        <Button
          type="submit"
          name="op"
          value="remove"
          variant="ghost"
          size="icon"
          disabled={pending}
          className="hover:text-danger"
          aria-label={`Remove ${noun}: ${title}`}
          title="Remove"
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </form>
      {state.status === 'error' && (
        <p role="alert" className="max-w-[32ch] text-right text-sm text-danger">
          {state.message}
        </p>
      )}
    </div>
  );
}

function RenameForm({ pathId, type, id, title, onDone }: { pathId: string; type: 'module' | 'lesson'; id: string; title: string; onDone: () => void }) {
  const [state, onSubmit, pending] = useFormAction(renameItemAction.bind(null, pathId), { status: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  useEffect(() => {
    if (state.status === 'success') onDone();
  }, [state.status, onDone]);
  return (
    <form onSubmit={onSubmit} className="flex w-full flex-col gap-2 sm:flex-row sm:items-start" noValidate>
      <input type="hidden" name="targetType" value={type} />
      <input type="hidden" name="targetId" value={id} />
      <Field label={`New ${type} title`} hideLabel error={state.status === 'error' ? (state.fieldErrors?.title ?? [state.message]) : undefined} className="flex-1">
        <Input ref={input} name="title" defaultValue={title} maxLength={200} onKeyDown={(e) => e.key === 'Escape' && onDone()} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="md" pending={pending}>
          Save
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function PathTextEditor({ pathId, title, description }: { pathId: string; title: string; description: string | null }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(updatePathTextAction.bind(null, pathId), { status: 'idle' });
  // Close the editor once per successful save (adjusting state during render, not in an effect).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.status === 'success') setOpen(false);
  }
  if (!open) {
    return (
      <Button variant="link" onClick={() => setOpen(true)}>
        Edit title and description
      </Button>
    );
  }
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <form onSubmit={onSubmit} className="mt-2 max-w-2xl space-y-4 rounded-panel border border-line bg-surface p-5" noValidate>
      <Field label="Title" error={errors?.title}>
        <Input name="title" defaultValue={title} maxLength={200} />
      </Field>
      <Field label="Description" error={errors?.description}>
        <Textarea name="description" defaultValue={description ?? ''} rows={3} maxLength={2000} />
      </Field>
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" pending={pending}>
          Save changes
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AcceptPathButton({ pathId }: { pathId: string }) {
  const [state, action, pending] = useActionState(acceptPathAction.bind(null, pathId), { status: 'idle' });
  return (
    <form action={action} className="flex flex-col gap-2">
      <Button type="submit" size="lg" pending={pending}>
        Start this path
      </Button>
      {state.status === 'error' && (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function RemovePathButton({ pathId, title, mode }: { pathId: string; title: string; mode: 'delete-draft' | 'delete' | 'archive' }) {
  const action = mode === 'archive' ? archivePathAction : deletePathAction;
  const [state, formAction, pending] = useActionState(action.bind(null, pathId), { status: 'idle' });
  const copy = {
    'delete-draft': { trigger: 'Delete draft', title: 'Delete this draft?', body: `“${title}” will be deleted. You can plan a new path at any time.`, confirm: 'Delete draft' },
    delete: { trigger: 'Delete path', title: 'Delete this path?', body: `“${title}” and your progress in it will be permanently deleted. Archive it instead to keep your history.`, confirm: 'Delete path' },
    archive: { trigger: 'Archive path', title: 'Archive this path?', body: `“${title}” will move out of your active paths. Your progress is kept.`, confirm: 'Archive path' },
  }[mode];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={mode === 'archive' ? 'secondary' : 'ghost'} className={mode === 'archive' ? undefined : 'text-danger hover:text-danger'}>
          {copy.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent title={copy.title} description={copy.body}>
        <form action={formAction} className="flex flex-wrap justify-end gap-3">
          {state.status === 'error' && (
            <Notice tone="error" className="w-full">
              {state.message}
            </Notice>
          )}
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" variant={mode === 'archive' ? 'primary' : 'danger'} pending={pending}>
            {copy.confirm}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
