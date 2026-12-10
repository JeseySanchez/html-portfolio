'use client';
import { Button, ChoiceGroup, Dialog, DialogClose, DialogContent, DialogTrigger, Notice } from '@lumen/ui';
import { BookOpenCheck, Settings2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { rewriteLessonAction, setLessonCompletedAction, updateReadingAction } from '@/actions/lessons';
import { useFormAction } from '@/lib/use-form-action';

/** "Mark as read": with a next lesson it also moves on; a read lesson can be reopened. */
export function CompleteLesson({ lessonId, completed, nextTitle }: { lessonId: string; completed: boolean; nextTitle: string | null }) {
  const [state, onSubmit, pending] = useFormAction(setLessonCompletedAction.bind(null, lessonId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {completed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 font-medium text-success">
            <BookOpenCheck aria-hidden className="size-5" /> You’ve read this lesson
          </p>
          <Button type="submit" name="intent" value="reopen" variant="ghost" size="sm" pending={pending}>
            Mark as unread
          </Button>
        </div>
      ) : (
        <Button type="submit" name="intent" value="complete" pending={pending} className="self-start">
          {nextTitle ? 'Mark as read and continue' : 'Mark as read'}
        </Button>
      )}
      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

const ADJUSTMENTS = [
  { value: 'simpler', label: 'Simpler', hint: 'Smaller steps and everyday analogies' },
  { value: 'deeper', label: 'Go deeper', hint: 'More precision, the reasoning behind it, edge cases' },
  { value: 'more_examples', label: 'More examples', hint: 'Extra worked examples, building up' },
  { value: 'fresh', label: 'Explain it differently', hint: 'The same goals from a new angle' },
];

/** Asks for a new version of the lesson. The current version stays readable until the new one is ready. */
export function RewriteLesson({ lessonId }: { lessonId: string }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(rewriteLessonAction.bind(null, lessonId), { status: 'idle' });
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.status === 'success') setOpen(false);
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <Sparkles aria-hidden className="size-4" /> Rewrite this lesson
        </Button>
      </DialogTrigger>
      <DialogContent title="Rewrite this lesson" description="Lumen writes a new version for you. This one stays until the new version is ready." className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} className="space-y-5">
          <ChoiceGroup name="adjustment" legend="What would help?" options={ADJUSTMENTS} defaultValue="simpler" />
          {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Rewrite lesson
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface ReadingSettings {
  font: 'sans' | 'serif';
  width: 'narrow' | 'standard' | 'wide';
  spacing: 'standard' | 'relaxed';
  fontScale: number;
}

const SIZES = [
  { value: '0.9', label: 'Small' },
  { value: '1', label: 'Standard' },
  { value: '1.15', label: 'Large' },
  { value: '1.3', label: 'Extra large' },
];

/** Reading preferences: typeface, line length, line spacing and text size (text size applies app-wide). */
export function ReadingSettingsDialog({ settings }: { settings: ReadingSettings }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(updateReadingAction, { status: 'idle' });
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.status === 'success') setOpen(false);
  }
  const size = SIZES.reduce((best, s) => (Math.abs(Number(s.value) - settings.fontScale) < Math.abs(Number(best.value) - settings.fontScale) ? s : best)).value;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Settings2 aria-hidden className="size-4" /> Reading settings
        </Button>
      </DialogTrigger>
      <DialogContent title="Reading settings" className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} className="space-y-5">
          <ChoiceGroup
            name="readingFont"
            legend="Typeface"
            columns={2}
            defaultValue={settings.font}
            options={[
              { value: 'serif', label: <span className="font-serif text-lg">Serif</span>, hint: 'Book-like, for long reading' },
              { value: 'sans', label: <span className="font-sans">Sans serif</span>, hint: 'Clean and compact' },
            ]}
          />
          <ChoiceGroup
            name="readingWidth"
            legend="Line length"
            columns={3}
            defaultValue={settings.width}
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'standard', label: 'Standard' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
          <ChoiceGroup
            name="readingSpacing"
            legend="Line spacing"
            columns={2}
            defaultValue={settings.spacing}
            options={[
              { value: 'standard', label: 'Standard' },
              { value: 'relaxed', label: 'Relaxed' },
            ]}
          />
          <ChoiceGroup name="fontScale" legend="Text size (everywhere in Lumen)" columns={2} defaultValue={size} options={SIZES} />
          {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" pending={pending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
