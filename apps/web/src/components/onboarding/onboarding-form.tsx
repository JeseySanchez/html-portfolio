'use client';
import { EXPLANATION_STYLES } from '@lumen/core/domain';
import { Button, Checkbox, ChoiceGroup, Field, Input, Notice, Select, cn } from '@lumen/ui';
import { useEffect, useRef, useState } from 'react';
import { completeOnboardingAction } from '@/actions/onboarding';
import { useFormAction } from '@/lib/use-form-action';
import { emptyGoal, GoalFields, type GoalValues, type SubjectOption } from '@/components/goals/goal-fields';

const STEPS = ['About you', 'How you learn', 'Your first goal'] as const;
/** Which step owns each field, so a server-side error can take the learner straight to it. */
const FIELD_STEP: Record<string, number> = {
  displayName: 0, timezone: 0, isAdult: 0,
  explanationStyle: 1, weeklyMinutesTarget: 1, sessionLengthMin: 1, gamificationEnabled: 1,
};

const WEEKLY = [
  { value: '60', label: '1 hour a week' },
  { value: '180', label: '3 hours a week' },
  { value: '300', label: '5 hours a week' },
  { value: '600', label: '10 hours a week' },
];
const SESSION = [
  { value: '10', label: '10 minutes' },
  { value: '25', label: '25 minutes' },
  { value: '45', label: '45 minutes' },
  { value: '90', label: '90 minutes' },
];

export function OnboardingForm({ subjects, aiEnabled, minDate, timeZones }: { subjects: SubjectOption[]; aiEnabled: boolean; minDate: string; timeZones: string[] }) {
  const [state, onSubmit, pending] = useFormAction(completeOnboardingAction, { status: 'idle' });
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<GoalValues>(emptyGoal);
  const [timezone, setTimezone] = useState('UTC');
  const [stepError, setStepError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errors = state.status === 'error' ? state.fieldErrors : undefined;

  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Detecting the browser time zone is only possible after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (tz) setTimezone(tz);
  }, []);

  useEffect(() => {
    if (!errors) return;
    const first = Object.keys(errors)[0] ?? '';
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStep(first.startsWith('goal') ? 2 : (FIELD_STEP[first] ?? 0));
  }, [errors]);

  const goTo = (next: number) => {
    setStep(next);
    setStepError(null);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  /** Light client-side check so learners don't move on with a required field empty. The server validates everything. */
  const advance = () => {
    const panel = formRef.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const invalid = panel ? Array.from(panel.querySelectorAll<HTMLInputElement>('input,select,textarea')).find((el) => !el.checkValidity()) : undefined;
    if (invalid) {
      setStepError('Please complete the highlighted information before continuing.');
      invalid.focus();
      return;
    }
    goTo(step + 1);
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-10" noValidate>
      <ol className="flex gap-2" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1">
            <span className={cn('block h-1 rounded-full', i <= step ? 'bg-accent' : 'bg-line')} />
            <span className={cn('mt-2 block text-sm', i === step ? 'font-medium text-ink' : 'text-ink-muted')} aria-current={i === step ? 'step' : undefined}>
              {i + 1}. {label}
            </span>
          </li>
        ))}
      </ol>

      <h2 ref={headingRef} tabIndex={-1} className="mt-10 text-xl font-semibold focus:outline-none">
        {STEPS[step]}
      </h2>

      <div data-step="0" hidden={step !== 0} className="mt-6 space-y-5">
        <Field label="What should we call you?" error={errors?.displayName}>
          <Input name="displayName" autoComplete="given-name" required maxLength={80} />
        </Field>
        <Field label="Time zone" hint="Used to schedule reviews and count study days." error={errors?.timezone}>
          <Select name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz.replaceAll('_', ' ')}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          name="isAdult"
          required
          label="I am 18 or older"
          description="During early access Lumen is available to adults only. Learning experiences for younger learners will follow with additional protections."
          error={errors?.isAdult}
        />
      </div>

      <div data-step="1" hidden={step !== 1} className="mt-6 space-y-7">
        <ChoiceGroup
          name="explanationStyle"
          legend="How do you like things explained?"
          defaultValue="balanced"
          options={EXPLANATION_STYLES.map((s) => ({ value: s.value, label: s.label, hint: s.hint }))}
          columns={2}
          error={errors?.explanationStyle}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Time you can give each week" error={errors?.weeklyMinutesTarget}>
            <Select name="weeklyMinutesTarget" defaultValue="180">
              {WEEKLY.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="A typical study session" error={errors?.sessionLengthMin}>
            <Select name="sessionLengthMin" defaultValue="25">
              {SESSION.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Checkbox
          name="gamificationEnabled"
          defaultChecked
          label="Show streaks and achievements"
          description="They only reward real progress, never time spent. You can turn them off at any time."
        />
      </div>

      <div data-step="2" hidden={step !== 2} className="mt-6">
        <GoalFields values={goal} onChange={setGoal} subjects={subjects} errors={errors} aiEnabled={aiEnabled} minDate={minDate} />
      </div>

      {(stepError || (state.status === 'error' && !errors)) && (
        <Notice tone="error" className="mt-6">
          {stepError ?? (state.status === 'error' ? state.message : null)}
        </Notice>
      )}

      <div className="mt-10 flex items-center justify-between gap-3 border-t border-line pt-6">
        {step > 0 ? (
          <Button type="button" variant="ghost" onClick={() => goTo(step - 1)}>
            Back
          </Button>
        ) : (
          <span />
        )}
        {step < STEPS.length - 1 ? (
          <Button type="button" onClick={advance}>
            Continue
          </Button>
        ) : (
          <Button type="submit" pending={pending}>
            Start learning
          </Button>
        )}
      </div>
    </form>
  );
}
