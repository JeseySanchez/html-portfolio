'use client';
import { PRACTICE, readingEstimate, type PracticeKind } from '@lumen/core/domain';
import { Button, Checkbox, ChoiceGroup, Field, Input, Notice } from '@lumen/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { requestPracticeAction } from '@/actions/practice';
import type { ActionState } from '@/lib/action-state-types';
import type { PracticePanelView } from '@/lib/research-types';

const pages = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'page' : 'pages'}`;

/**
 * Chooses cards or a quiz and the sources they come from, then starts writing them. The page shows
 * the progress and the result. `blocked` holds a reason per kind when that kind can't be made.
 */
export function PracticeMaker({ view, blocked: blockedBy }: { view: PracticePanelView; blocked: Record<PracticeKind, string | null> }) {
  const [kind, setKind] = useState<PracticeKind>(blockedBy.cards && !blockedBy.quiz ? 'quiz' : 'cards');
  const [chosen, setChosen] = useState<string[]>(view.defaultSourceIds);
  const [focus, setFocus] = useState('');
  const [state, setState] = useState<ActionState>({ status: 'idle' });
  const [pending, startTransition] = useTransition();

  const estimate = readingEstimate(view.sources.filter((s) => chosen.includes(s.id)));
  const toggle = (id: string, on: boolean) => setChosen((list) => (on ? view.sources.map((s) => s.id).filter((x) => x === id || list.includes(x)) : list.filter((x) => x !== id)));
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const blocked =
    blockedBy[kind] ??
    (chosen.length === 0 ? 'Choose at least one source.' : !estimate.fits ? `That’s about ${pages(estimate.pages)}; one set can read about ${pages(view.cap.pages)}. Choose fewer sources.` : null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    startTransition(async () => {
      const result = await requestPracticeAction(view.notebook.id, { kind, sourceIds: chosen, focus });
      setState(result);
      if (result.status === 'success') setFocus('');
    });
  };

  return (
    <form id="make" onSubmit={onSubmit} aria-labelledby="make-heading" className="scroll-mt-20 space-y-6 rounded-panel border border-line bg-surface p-5">
      <h2 id="make-heading" className="text-lg font-semibold">
        Make cards or a quiz
      </h2>
      <ChoiceGroup
        name="kind"
        legend="What to make"
        columns={2}
        value={kind}
        onChange={(v) => {
          setKind(v as PracticeKind);
          setState({ status: 'idle' });
        }}
        options={[
          { value: 'cards', label: 'Flashcards', hint: `About ${PRACTICE.cardsPerSet} cards for your daily reviews.` },
          { value: 'quiz', label: 'Quiz', hint: `${PRACTICE.quizQuestions} questions, checked as you answer.` },
        ]}
        error={errors?.kind}
      />
      <fieldset aria-describedby="practice-reading">
        <legend className="mb-2 text-sm font-medium">Sources to read</legend>
        <div className="space-y-2.5">
          {view.sources.map((s) => (
            <Checkbox key={s.id} label={s.title} description={`About ${pages(s.pages)}`} checked={chosen.includes(s.id)} onChange={(e) => toggle(s.id, e.currentTarget.checked)} />
          ))}
        </div>
        <p id="practice-reading" className={estimate.fits ? 'mt-3 text-sm text-ink-muted' : 'mt-3 text-sm font-medium text-danger'} aria-live="polite">
          {chosen.length === 0 ? 'No sources chosen.' : `Reads about ${pages(estimate.pages)} in full, of the ${pages(view.cap.pages)} one set can read.`}
        </p>
        {errors?.sourceIds && <p className="mt-1.5 text-sm font-medium text-danger">{errors.sourceIds[0]}</p>}
      </fieldset>
      <Field label="Focus" hint="Optional. For example: chapter 2, or the key definitions." error={errors?.focus?.[0]}>
        <Input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={PRACTICE.focusMaxChars} autoComplete="off" />
      </Field>
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" pending={pending} disabled={Boolean(blocked)} aria-describedby={blocked ? 'practice-blocked' : undefined}>
          {kind === 'quiz' ? 'Make a quiz' : 'Make flashcards'}
        </Button>
        {blocked ? (
          <p id="practice-blocked" className="text-sm text-ink-muted">
            {blocked}
          </p>
        ) : (
          <p className="text-sm text-ink-muted">Takes a minute or two. It counts towards your monthly AI usage.</p>
        )}
      </div>
    </form>
  );
}
