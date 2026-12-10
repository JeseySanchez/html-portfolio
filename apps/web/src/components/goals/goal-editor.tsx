'use client';
import { Button, Notice } from '@lumen/ui';
import { useEffect, useState } from 'react';
import type { ActionState } from '@/lib/action-state-types';
import { useFormAction } from '@/lib/use-form-action';
import { emptyGoal, GoalFields, type GoalValues, type SubjectOption } from './goal-fields';

/** Create or edit a goal. On successful creation the form clears for the next goal. */
export function GoalEditor({
  action,
  initial = emptyGoal,
  submitLabel,
  subjects,
  aiEnabled,
  minDate,
  onCancelHref,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  initial?: GoalValues;
  submitLabel: string;
  subjects: SubjectOption[];
  aiEnabled: boolean;
  minDate: string;
  onCancelHref?: string;
}) {
  const [values, setValues] = useState<GoalValues>(initial);
  const [state, onSubmit, pending] = useFormAction(action, { status: 'idle' });

  useEffect(() => {
    // Clear the form once a new goal has been saved.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (state.status === 'success') setValues(emptyGoal);
  }, [state]);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <GoalFields values={values} onChange={setValues} subjects={subjects} errors={state.status === 'error' ? state.fieldErrors : undefined} aiEnabled={aiEnabled} minDate={minDate} />
      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
      {state.status === 'success' && state.message && <Notice tone="success">{state.message}</Notice>}
      <div className="flex gap-3">
        <Button type="submit" pending={pending}>
          {submitLabel}
        </Button>
        {onCancelHref && (
          <Button asChild variant="ghost">
            <a href={onCancelHref}>Cancel</a>
          </Button>
        )}
      </div>
    </form>
  );
}
