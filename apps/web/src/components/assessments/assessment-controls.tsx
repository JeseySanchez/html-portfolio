'use client';
import { Button, Field, Input, Notice, Textarea, cn } from '@lumen/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { answerQuestionAction, requestAssessmentAction, startAttemptAction } from '@/actions/assessments';
import { useFormAction } from '@/lib/use-form-action';
import type { AssessmentScope } from '@lumen/core/domain';

/** "Make a quiz" / "New questions": starts writing a question set. */
export function CreateAssessment({ scope, pathId, label, variant = 'secondary' }: { scope: AssessmentScope; pathId: string; label: string; variant?: 'primary' | 'secondary' | 'ghost' }) {
  const [state, onSubmit, pending] = useFormAction(requestAssessmentAction.bind(null, scope, pathId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <Button type="submit" variant={variant} size="sm" pending={pending}>
        {label}
      </Button>
      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

/** Starts a first attempt or a retake. */
export function StartAttempt({ assessmentId, label, variant = 'primary' }: { assessmentId: string; label: string; variant?: 'primary' | 'secondary' }) {
  const [state, onSubmit, pending] = useFormAction(startAttemptAction.bind(null, assessmentId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <Button type="submit" variant={variant} pending={pending}>
        {label}
      </Button>
      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

type AnswerFormProps = {
  assessmentId: string;
  attemptId: string;
  questionId: string;
  type: 'mcq' | 'true_false' | 'fill_blank' | 'short_answer';
  /** Pre-rendered option labels (mcq). */
  options: ReactNode[];
  aiGrading: boolean;
};

/** The answer form for the current question. Checking replaces it with the verdict (server render). */
export function AnswerForm({ assessmentId, attemptId, questionId, type, options, aiGrading }: AnswerFormProps) {
  const [state, onSubmit, pending] = useFormAction(answerQuestionAction.bind(null, assessmentId, attemptId, questionId), { status: 'idle' });
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const field = state.status === 'error' ? state.fieldErrors : undefined;
  const fieldError = field ? Object.values(field)[0]?.[0] : undefined;
  const ready = type === 'mcq' || type === 'true_false' ? chosen !== null : text.trim().length > 0;

  const choices =
    type === 'mcq'
      ? options.map((label, i) => ({ value: String(i), label }))
      : type === 'true_false'
        ? [
            { value: 'true', label: 'True' },
            { value: 'false', label: 'False' },
          ]
        : [];

  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-4" aria-label="Your answer">
      {choices.length > 0 && (
        <fieldset>
          <legend className="sr-only">Choose one answer</legend>
          <div className={cn('grid gap-2', type === 'true_false' && 'sm:grid-cols-2')}>
            {choices.map((c) => (
              <label
                key={c.value}
                className="flex cursor-pointer items-start gap-3 rounded-control border border-line-strong bg-surface px-3.5 py-3 transition-colors hover:border-ink-subtle has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
              >
                <input
                  type="radio"
                  name={type === 'mcq' ? 'choice' : 'value'}
                  value={c.value}
                  checked={chosen === c.value}
                  onChange={() => setChosen(c.value)}
                  className="mt-1 size-4 shrink-0 accent-[var(--lm-accent)] focus-visible:outline-none"
                />
                <span>{c.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {type === 'fill_blank' && (
        <Field label="Your answer for the blank" error={fieldError}>
          <Input name="value" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} autoComplete="off" spellCheck={false} />
        </Field>
      )}
      {type === 'short_answer' && (
        <Field label="Your answer" hint="A few sentences in your own words. It’s checked against what a good answer should cover." error={fieldError}>
          <Textarea name="text" rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} />
        </Field>
      )}
      {type === 'short_answer' && !aiGrading && <Notice>Written answers can’t be checked right now. Try again later.</Notice>}
      {state.status === 'error' && !fieldError && <Notice tone="error">{state.message}</Notice>}
      <Button type="submit" pending={pending} disabled={!ready || (type === 'short_answer' && !aiGrading)}>
        {pending && type === 'short_answer' ? 'Checking your answer…' : 'Check answer'}
      </Button>
    </form>
  );
}

/** Moves focus to the newest verdict after an answer is checked, so keyboard and screen-reader users hear it. */
export function FocusHere({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = `lm-focused-${id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    ref.current?.focus();
  }, [id]);
  return (
    <div ref={ref} tabIndex={-1} className={cn('focus:outline-none', className)}>
      {children}
    </div>
  );
}
