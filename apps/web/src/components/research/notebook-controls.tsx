'use client';
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Field, Input, Notice, Textarea } from '@lumen/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { createNotebookAction, deleteNotebookAction, updateNotebookAction } from '@/actions/research';
import { useFormAction } from '@/lib/use-form-action';

function NotebookFields({ title, description, errors }: { title?: string; description?: string | null; errors?: Record<string, string[]> }) {
  return (
    <>
      <Field label="Title" error={errors?.title?.[0]}>
        <Input name="title" required maxLength={120} defaultValue={title} placeholder="For example, Cell biology" autoComplete="off" />
      </Field>
      <Field label="Description" hint="Optional. What this notebook is for." error={errors?.description?.[0]}>
        <Textarea name="description" rows={3} maxLength={1000} defaultValue={description ?? ''} />
      </Field>
    </>
  );
}

/** Creates a notebook and opens it. */
export function CreateNotebook({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(createNotebookAction, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant}>New notebook</Button>
      </DialogTrigger>
      <DialogContent title="New notebook" description="A notebook holds the sources for one topic: your PDFs, documents and notes.">
        <form onSubmit={onSubmit} className="space-y-5">
          <NotebookFields errors={errors} />
          {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Create notebook
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditNotebook({ notebook }: { notebook: { id: string; title: string; description: string | null } }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(async (prev: Parameters<typeof updateNotebookAction>[1], form: FormData) => {
    const next = await updateNotebookAction(notebook.id, prev, form);
    if (next.status === 'success') setOpen(false);
    return next;
  }, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Pencil aria-hidden className="size-4" /> Edit
        </Button>
      </DialogTrigger>
      <DialogContent title="Edit notebook">
        <form onSubmit={onSubmit} className="space-y-5">
          <NotebookFields title={notebook.title} description={notebook.description} errors={errors} />
          {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteNotebook({ notebook }: { notebook: { id: string; title: string; sourceCount: number } }) {
  const [state, onSubmit, pending] = useFormAction(deleteNotebookAction.bind(null, notebook.id), { status: 'idle' });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Trash2 aria-hidden className="size-4" /> Delete
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete this notebook?"
        description={
          notebook.sourceCount > 0
            ? `“${notebook.title}” and its ${notebook.sourceCount === 1 ? 'source' : `${notebook.sourceCount} sources`}, including the uploaded files, are deleted for good.`
            : `“${notebook.title}” is deleted for good.`
        }
      >
        <form onSubmit={onSubmit} className="space-y-4">
          {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" pending={pending}>
              Delete notebook
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
