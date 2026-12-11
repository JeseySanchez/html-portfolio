'use client';
import { MATERIALS, STUDY_KIND_OPTIONS, readingEstimate, studyKindLabel, type StudyKindOption } from '@lumen/core/domain';
import { Button, Checkbox, ChoiceGroup, Field, Input, Notice } from '@lumen/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { requestMaterialAction } from '@/actions/materials';
import type { ActionState } from '@/lib/action-state-types';
import type { MaterialsPanelView } from '@/lib/research-types';

const pages = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'page' : 'pages'}`;

/** Chooses what to make and which sources it reads, then starts it (the material page shows it being written). */
export function MaterialMaker({ view, disabled }: { view: MaterialsPanelView; disabled: string | null }) {
  const [kind, setKind] = useState<StudyKindOption>('summary');
  const [chosen, setChosen] = useState<string[]>(view.defaultSourceIds);
  const [focus, setFocus] = useState('');
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [pending, startTransition] = useTransition();

  const estimate = readingEstimate(view.sources.filter((s) => chosen.includes(s.id)));
  const toggle = (id: string, on: boolean) => setChosen((list) => (on ? view.sources.map((s) => s.id).filter((x) => x === id || list.includes(x)) : list.filter((x) => x !== id)));
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const blocked = disabled ?? (chosen.length === 0 ? 'Choose at least one source.' : !estimate.fits ? `That’s about ${pages(estimate.pages)}; one material can read about ${pages(view.cap.pages)}. Choose fewer sources.` : null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    startTransition(async () => {
      const result = await requestMaterialAction(view.notebook.id, { kind, sourceIds: chosen, focus });
      if (result) setState(result);
    });
  };

  return (
    <form onSubmit={onSubmit} aria-labelledby="make-heading" className="space-y-6 rounded-panel border border-line bg-surface p-5">
      <h2 id="make-heading" className="text-lg font-semibold">
        Make a study material
      </h2>
      <ChoiceGroup
        name="kind"
        legend="What to make"
        columns={2}
        value={kind}
        onChange={(v) => setKind(v as StudyKindOption)}
        options={STUDY_KIND_OPTIONS.map((k) => ({ value: k.value, label: k.label, hint: k.description }))}
        error={errors?.kind}
      />
      <fieldset aria-describedby="material-reading">
        <legend className="mb-2 text-sm font-medium">Sources to read</legend>
        <div className="space-y-2.5">
          {view.sources.map((s) => (
            <Checkbox key={s.id} label={s.title} description={`About ${pages(s.pages)}`} checked={chosen.includes(s.id)} onChange={(e) => toggle(s.id, e.currentTarget.checked)} />
          ))}
        </div>
        <p id="material-reading" className={estimate.fits ? 'mt-3 text-sm text-ink-muted' : 'mt-3 text-sm font-medium text-danger'} aria-live="polite">
          {chosen.length === 0
            ? 'No sources chosen.'
            : `Reads about ${pages(estimate.pages)} in full, of the ${pages(view.cap.pages)} one material can read.`}
        </p>
        {errors?.sourceIds && <p className="mt-1.5 text-sm font-medium text-danger">{errors.sourceIds[0]}</p>}
      </fieldset>
      <Field label="Focus" hint="Optional. For example: chapters 3 and 4, or what matters for Friday’s test." error={errors?.focus?.[0]}>
        <Input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={MATERIALS.focusMaxChars} autoComplete="off" />
      </Field>
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" pending={pending} disabled={Boolean(blocked)} aria-describedby={blocked ? 'make-blocked' : undefined}>
          Make {studyKindLabel(kind).toLowerCase()}
        </Button>
        {blocked ? (
          <p id="make-blocked" className="text-sm text-ink-muted">
            {blocked}
          </p>
        ) : (
          <p className="text-sm text-ink-muted">Takes a minute or two. It counts towards your monthly AI usage.</p>
        )}
      </div>
    </form>
  );
}
