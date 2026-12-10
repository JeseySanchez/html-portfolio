'use client';
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Notice } from '@lumen/ui';
import Link from 'next/link';
import { useActionState } from 'react';
import { deleteGoalAction, setGoalStatusAction } from '@/actions/goals';

export function GoalRowActions({
  goalId,
  title,
  status,
  canPlan = false,
}: {
  goalId: string;
  title: string;
  status: 'active' | 'paused' | 'achieved' | 'archived';
  canPlan?: boolean;
}) {
  const [deleteState, deleteAction, deleting] = useActionState(deleteGoalAction, { status: 'idle' });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {canPlan && status === 'active' && (
        <Button asChild variant="ghost" size="sm">
          <Link href={`/paths/new?goal=${goalId}`} aria-label={`Plan a path: ${title}`}>
            Plan a path
          </Link>
        </Button>
      )}
      <Button asChild variant="ghost" size="sm">
        <Link href={`/goals/${goalId}`} aria-label={`Edit: ${title}`}>
          Edit
        </Link>
      </Button>
      {status === 'active' && <StatusChange goalId={goalId} title={title} to="paused" label="Pause" />}
      {status === 'paused' && <StatusChange goalId={goalId} title={title} to="active" label="Resume" />}
      {(status === 'active' || status === 'paused') && <StatusChange goalId={goalId} title={title} to="achieved" label="Mark achieved" />}
      {(status === 'achieved' || status === 'archived') && <StatusChange goalId={goalId} title={title} to="active" label="Make active" />}
      {status !== 'archived' && <StatusChange goalId={goalId} title={title} to="archived" label="Archive" />}
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="ghost" size="sm" className="text-danger hover:text-danger" aria-label={`Delete: ${title}`}>
            Delete
          </Button>
        </DialogTrigger>
        <DialogContent title="Delete this goal?" description={`“${title}” will be permanently deleted. Archive it instead if you might come back to it.`}>
          <form action={deleteAction} className="flex justify-end gap-3">
            <input type="hidden" name="goalId" value={goalId} />
            {deleteState.status === 'error' && <Notice tone="error">{deleteState.message}</Notice>}
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Keep goal
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" pending={deleting}>
              Delete goal
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusChange({ goalId, title, to, label }: { goalId: string; title: string; to: string; label: string }) {
  return (
    <form action={setGoalStatusAction}>
      <input type="hidden" name="goalId" value={goalId} />
      <input type="hidden" name="status" value={to} />
      <Button type="submit" variant="ghost" size="sm" aria-label={`${label}: ${title}`}>
        {label}
      </Button>
    </form>
  );
}
