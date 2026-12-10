'use client';
import { LEVELS } from '@lumen/core/domain';
import { Badge, Button, Field, Notice, Select, Textarea } from '@lumen/ui';
import { useState } from 'react';
import { requestPathAction } from '@/actions/paths';
import { useFormAction } from '@/lib/use-form-action';

export interface PathRequestDefaults {
  topic: string;
  goalId: string;
  subjectId: string;
  currentLevel: string;
  targetLevel: string;
}

export function PathRequestForm({
  defaults,
  goals,
  subjects,
  requestKey,
}: {
  defaults: PathRequestDefaults;
  goals: { id: string; title: string; subjectId: string | null; currentLevel: number; targetLevel: number }[];
  subjects: { id: string; name: string }[];
  requestKey: string;
}) {
  const [state, onSubmit, pending] = useFormAction(requestPathAction, { status: 'idle' });
  const [values, setValues] = useState(defaults);
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const set = (key: keyof PathRequestDefaults) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  // Picking a goal fills in the rest, which the learner can still change.
  const chooseGoal = (e: { target: { value: string } }) => {
    const goal = goals.find((g) => g.id === e.target.value);
    setValues((v) =>
      goal
        ? {
            ...v,
            goalId: goal.id,
            topic: v.topic || goal.title,
            subjectId: goal.subjectId ?? v.subjectId,
            currentLevel: String(goal.currentLevel),
            targetLevel: String(Math.max(goal.targetLevel, Math.min(5, goal.currentLevel + 1))),
          }
        : { ...v, goalId: '' },
    );
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <input type="hidden" name="requestKey" value={requestKey} />
      {goals.length > 0 && (
        <Field label="For which goal?" hint="Optional. Linking a goal keeps your plan and progress together." error={errors?.goalId}>
          <Select name="goalId" value={values.goalId} onChange={chooseGoal}>
            <option value="">Not linked to a goal</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="What do you want to learn?" hint="Be specific about what you want to be able to do." error={errors?.topic}>
        <Textarea name="topic" value={values.topic} onChange={set('topic')} rows={3} maxLength={300} required placeholder="Analyse sales spreadsheets with Python and pandas" />
      </Field>
      <Field label="Subject" error={errors?.subjectId}>
        <Select name="subjectId" value={values.subjectId} onChange={set('subjectId')}>
          <option value="">Let Lumen decide</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Where you are now" error={errors?.currentLevel}>
          <Select name="currentLevel" value={values.currentLevel} onChange={set('currentLevel')}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Where this path should take you" error={errors?.targetLevel}>
          <Select name="targetLevel" value={values.targetLevel} onChange={set('targetLevel')}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Anything else?" hint="Optional. What you already know, what to skip, or what you need it for." error={errors?.notes}>
        <Textarea name="notes" rows={3} maxLength={1000} placeholder="I already use Excel daily. I need this for monthly sales reports." />
      </Field>

      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}

      <div className="flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center">
        <Button type="submit" size="lg" pending={pending}>
          Plan my path
        </Button>
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Badge tone="accent">AI-assisted</Badge> You’ll review the plan before it starts.
        </p>
      </div>
    </form>
  );
}
