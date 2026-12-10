'use client';
import { EXPLANATION_STYLES } from '@lumen/core/domain';
import { Button, Checkbox, ChoiceGroup, Dialog, DialogClose, DialogContent, DialogTrigger, Field, Input, Notice, Select } from '@lumen/ui';
import { deleteAccountAction, updatePreferencesAction, updateProfileAction } from '@/actions/settings';
import type { ActionState } from '@/lib/action-state-types';
import { useFormAction } from '@/lib/use-form-action';

function Result({ state }: { state: ActionState }) {
  if (state.status === 'success' && state.message) return <Notice tone="success">{state.message}</Notice>;
  if (state.status === 'error') return <Notice tone="error">{state.message}</Notice>;
  return null;
}

export function ProfileForm({ displayName, timezone, timeZones }: { displayName: string; timezone: string; timeZones: string[] }) {
  const [state, onSubmit, pending] = useFormAction(updateProfileAction, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <Field label="Name" error={errors?.displayName}>
        <Input name="displayName" defaultValue={displayName} maxLength={80} required autoComplete="given-name" />
      </Field>
      <Field label="Time zone" error={errors?.timezone}>
        <Select name="timezone" defaultValue={timezone}>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
      </Field>
      <Result state={state} />
      <Button type="submit" pending={pending}>
        Save profile
      </Button>
    </form>
  );
}

export interface PreferenceValues {
  explanationStyle: string;
  weeklyMinutesTarget: number;
  sessionLengthMin: number;
  gamificationEnabled: boolean;
  reducedMotion: boolean;
  fontScale: number;
  theme: string;
  desiredRetention: number;
}

export function PreferencesForm({ values }: { values: PreferenceValues }) {
  const [state, onSubmit, pending] = useFormAction(updatePreferencesAction, { status: 'idle' });
  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-10">
      <fieldset className="space-y-6">
        <legend className="text-lg font-semibold">Learning</legend>
        <ChoiceGroup
          name="explanationStyle"
          legend="How do you like things explained?"
          defaultValue={values.explanationStyle}
          options={EXPLANATION_STYLES.map((s) => ({ value: s.value, label: s.label, hint: s.hint }))}
          columns={2}
          error={errors?.explanationStyle}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Minutes per week" hint="Between 15 and 3000." error={errors?.weeklyMinutesTarget}>
            <Input name="weeklyMinutesTarget" type="number" min={15} max={3000} step={15} defaultValue={values.weeklyMinutesTarget} />
          </Field>
          <Field label="Session length (minutes)" hint="Between 5 and 240." error={errors?.sessionLengthMin}>
            <Input name="sessionLengthMin" type="number" min={5} max={240} step={5} defaultValue={values.sessionLengthMin} />
          </Field>
        </div>
        <Field
          label="Review target"
          hint="How likely you want to be to remember a reviewed item. Higher means more frequent reviews."
          error={errors?.desiredRetention}
        >
          <Select name="desiredRetention" defaultValue={values.desiredRetention.toFixed(2)} className="sm:max-w-72">
            <option value="0.80">80%: fewer reviews</option>
            <option value="0.85">85%</option>
            <option value="0.90">90%: recommended</option>
            <option value="0.95">95%: most reviews</option>
          </Select>
        </Field>
        <Checkbox name="gamificationEnabled" defaultChecked={values.gamificationEnabled} label="Show streaks and achievements" description="They only reward demonstrated progress." />
      </fieldset>

      <fieldset className="space-y-6 border-t border-line pt-8">
        <legend className="text-lg font-semibold">Appearance</legend>
        <ChoiceGroup
          name="theme"
          legend="Theme"
          defaultValue={values.theme}
          columns={3}
          options={[
            { value: 'system', label: 'Match device' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <Field label="Text size" error={errors?.fontScale}>
          <Select name="fontScale" defaultValue={values.fontScale.toFixed(2)} className="sm:max-w-72">
            <option value="0.90">Smaller</option>
            <option value="1.00">Default</option>
            <option value="1.15">Larger</option>
            <option value="1.30">Largest</option>
          </Select>
        </Field>
        <Checkbox name="reducedMotion" defaultChecked={values.reducedMotion} label="Reduce motion" description="Turns off animations, even if your device allows them." />
      </fieldset>

      <Result state={state} />
      <Button type="submit" pending={pending}>
        Save preferences
      </Button>
    </form>
  );
}

export function DeleteAccount() {
  const [state, onSubmit, pending] = useFormAction(deleteAccountAction, { status: 'idle' });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary" className="text-danger">
          Delete account
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete your account?"
        description="This permanently deletes your profile, goals, preferences and learning history. It can’t be undone. Download your data first if you want a copy."
      >
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label="Type DELETE to confirm" error={state.status === 'error' ? state.fieldErrors?.confirmation : undefined}>
            <Input name="confirmation" autoComplete="off" autoCapitalize="characters" />
          </Field>
          {state.status === 'error' && !state.fieldErrors && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Keep account
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" pending={pending}>
              Delete account
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
