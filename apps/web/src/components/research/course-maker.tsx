'use client';
import { COURSE, LEVELS, readingEstimate } from '@lumen/core/domain';
import { Badge, Button, Checkbox, Field, Input, Notice, Select } from '@lumen/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { requestCourseAction } from '@/actions/courses';
import type { ActionState } from '@/lib/action-state-types';
import type { CoursePanelView } from '@/lib/research-types';

const pages = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'page' : 'pages'}`;

/**
 * Chooses the sources a course is made from, the learner's level and an optional focus, then starts the
 * design and moves to its progress page. `blocked` says why a course can't be started right now.
 */
export function CourseMaker({ view, blocked: blockedBy }: { view: CoursePanelView; blocked: string | null }) {
  const [chosen, setChosen] = useState<string[]>(view.defaultSourceIds);
  const [currentLevel, setCurrentLevel] = useState('1');
  const [targetLevel, setTargetLevel] = useState('3');
  const [focus, setFocus] = useState('');
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [pending, startTransition] = useTransition();

  const estimate = readingEstimate(view.sources.filter((s) => chosen.includes(s.id)));
  const toggle = (id: string, on: boolean) => setChosen((list) => (on ? view.sources.map((s) => s.id).filter((x) => x === id || list.includes(x)) : list.filter((x) => x !== id)));
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const blocked =
    blockedBy ??
    (chosen.length === 0
      ? 'Choose at least one source.'
      : !estimate.fits
        ? `That’s about ${pages(estimate.pages)}; one course can read about ${pages(view.cap.pages)}. Choose fewer sources.`
        : Number(targetLevel) <= Number(currentLevel)
          ? 'Choose a target level above your current level.'
          : null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    startTransition(async () => {
      // On success the action moves to the progress page; only errors come back.
      setState(await requestCourseAction(view.notebook.id, { sourceIds: chosen, currentLevel, targetLevel, focus }));
    });
  };

  return (
    <form onSubmit={onSubmit} aria-labelledby="course-make-heading" className="space-y-6 rounded-panel border border-line bg-surface p-5">
      <h2 id="course-make-heading" className="text-lg font-semibold">
        Make a course
      </h2>
      <fieldset aria-describedby="course-reading">
        <legend className="mb-2 text-sm font-medium">Sources to teach from</legend>
        <div className="space-y-2.5">
          {view.sources.map((s) => (
            <Checkbox key={s.id} label={s.title} description={`About ${pages(s.pages)}`} checked={chosen.includes(s.id)} onChange={(e) => toggle(s.id, e.currentTarget.checked)} />
          ))}
        </div>
        <p id="course-reading" className={estimate.fits ? 'mt-3 text-sm text-ink-muted' : 'mt-3 text-sm font-medium text-danger'} aria-live="polite">
          {chosen.length === 0 ? 'No sources chosen.' : `Reads about ${pages(estimate.pages)} in full, of the ${pages(view.cap.pages)} one course can read.`}
        </p>
        {errors?.sourceIds && <p className="mt-1.5 text-sm font-medium text-danger">{errors.sourceIds[0]}</p>}
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Where you are now" error={errors?.currentLevel?.[0]}>
          <Select value={currentLevel} onChange={(e) => setCurrentLevel(e.target.value)}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Where the course should take you" error={errors?.targetLevel?.[0]}>
          <Select value={targetLevel} onChange={(e) => setTargetLevel(e.target.value)}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Focus" hint="Optional. For example: the first three chapters, or only the statistics." error={errors?.focus?.[0]}>
        <Input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={COURSE.focusMaxChars} autoComplete="off" />
      </Field>
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-5">
        <Button type="submit" pending={pending} disabled={Boolean(blocked)} aria-describedby={blocked ? 'course-blocked' : undefined}>
          Plan the course
        </Button>
        {blocked ? (
          <p id="course-blocked" className="text-sm text-ink-muted">
            {blocked}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <Badge tone="accent" className="shrink-0 whitespace-nowrap">AI-assisted</Badge> You’ll review the plan before it starts.
          </p>
        )}
      </div>
    </form>
  );
}
