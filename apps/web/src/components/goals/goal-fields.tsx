'use client';
import { LEVELS } from '@lumen/core/domain';
import { Badge, Button, Field, Input, Notice, Select, Textarea } from '@lumen/ui';
import { useState, useTransition } from 'react';
import { suggestGoalAction } from '@/actions/goals';

export interface GoalValues {
  title: string;
  description: string;
  subjectId: string;
  currentLevel: string;
  targetLevel: string;
  deadline: string;
}

export const emptyGoal: GoalValues = { title: '', description: '', subjectId: '', currentLevel: '0', targetLevel: '3', deadline: '' };

export interface SubjectOption {
  id: string;
  name: string;
}

/**
 * Goal inputs, optionally with an AI helper that drafts the fields from a free-text description.
 * The learner always reviews and can edit the draft before anything is saved.
 */
export function GoalFields({
  values,
  onChange,
  subjects,
  errors,
  aiEnabled,
  minDate,
}: {
  values: GoalValues;
  onChange: (values: GoalValues) => void;
  subjects: SubjectOption[];
  errors?: Record<string, string[]> | undefined;
  aiEnabled: boolean;
  minDate: string;
}) {
  const set = (key: keyof GoalValues) => (e: { target: { value: string } }) => onChange({ ...values, [key]: e.target.value });
  const prefix = (k: string) => errors?.[k] ?? errors?.[`goal.${k}`];

  return (
    <div className="space-y-5">
      {aiEnabled && <GoalDrafter onDraft={(draft) => onChange({ ...values, ...draft })} />}
      <Field label="Goal" hint="What do you want to be able to do?" error={prefix('title')}>
        <Input name="title" value={values.title} onChange={set('title')} maxLength={200} required placeholder="Analyse real-world data with Python" />
      </Field>
      <Field label="Details" hint="Optional. Why it matters to you, or what success looks like." error={prefix('description')}>
        <Textarea name="description" value={values.description} onChange={set('description')} maxLength={2000} rows={3} />
      </Field>
      <Field label="Subject" error={prefix('subjectId')}>
        <Select name="subjectId" value={values.subjectId} onChange={set('subjectId')}>
          <option value="">Not sure yet</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Where you are now" error={prefix('currentLevel')}>
          <Select name="currentLevel" value={values.currentLevel} onChange={set('currentLevel')}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Where you want to get to" error={prefix('targetLevel')}>
          <Select name="targetLevel" value={values.targetLevel} onChange={set('targetLevel')}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.value}. {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="-mt-2 text-sm text-ink-muted">{LEVELS.find((l) => String(l.value) === values.targetLevel)?.description}</p>
      <Field label="Target date" hint="Optional. We’ll pace your plan to fit." error={prefix('deadline')}>
        <Input name="deadline" type="date" min={minDate} value={values.deadline} onChange={set('deadline')} className="sm:max-w-56" />
      </Field>
    </div>
  );
}

function GoalDrafter({ onDraft }: { onDraft: (draft: Partial<GoalValues>) => void }) {
  const [text, setText] = useState('');
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string; question?: string | null; milestones?: string[] } | null>(null);

  const draft = () =>
    startTransition(async () => {
      const result = await suggestGoalAction(text);
      if (result.status === 'success' && result.data) {
        const s = result.data;
        onDraft({
          title: s.title,
          description: s.summary,
          subjectId: s.subjectId ?? '',
          currentLevel: String(s.currentLevel),
          targetLevel: String(s.targetLevel),
        });
        setMessage({ tone: 'success', text: 'Draft filled in below. Review and edit anything before saving.', question: s.clarifyingQuestion, milestones: s.milestones });
      } else if (result.status === 'error') {
        setMessage({ tone: 'error', text: result.message });
      }
    });

  return (
    <div className="rounded-panel border border-line bg-sunken p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Not sure how to phrase it?</p>
        <Badge tone="accent">AI-assisted</Badge>
      </div>
      <Field label="Describe what you want to learn" hideLabel className="mt-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder="e.g. I want to understand statistics well enough to analyse survey results at work"
        />
      </Field>
      <Button type="button" variant="secondary" size="sm" className="mt-3" pending={pending} disabled={text.trim().length < 5} onClick={draft}>
        Draft my goal
      </Button>
      {message && (
        <Notice tone={message.tone} className="mt-3">
          {message.text}
          {message.milestones && message.milestones.length > 0 && (
            <>
              <span className="mt-2 block font-medium text-ink">Possible first milestones</span>
              <ul className="mt-1 list-disc pl-5">
                {message.milestones.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          )}
          {message.question && <span className="mt-2 block">Worth thinking about: {message.question}</span>}
        </Notice>
      )}
    </div>
  );
}
