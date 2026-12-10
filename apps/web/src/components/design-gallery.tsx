'use client';
import { Badge, Button, Checkbox, ChoiceGroup, Dialog, DialogClose, DialogContent, DialogTrigger, EmptyState, ErrorState, Field, Input, Mark, Notice, Select, Skeleton, Spinner, Textarea } from '@lumen/ui';
import type { ReactNode } from 'react';

const swatches = ['paper', 'surface', 'sunken', 'ink', 'ink-muted', 'line', 'line-strong', 'accent', 'accent-soft', 'mark', 'danger', 'success'];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-10">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function DesignGallery() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-3xl font-semibold">Lumen design system</h1>
      <p className="mt-3 mb-10 text-ink-muted">Tokens and components. Switch your device theme to review dark mode.</p>

      <Section title="Colour">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {swatches.map((s) => (
            <li key={s} className="text-sm">
              <span className="block h-14 rounded-control border border-line" style={{ background: `var(--lm-${s})` }} />
              <span className="mt-1.5 block">{s}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type">
        <p className="text-display font-semibold tracking-[-0.03em]">Display</p>
        <p className="text-3xl font-semibold">Page title</p>
        <p className="text-xl font-semibold">Section title</p>
        <p className="mt-2 max-w-[60ch]">Interface text is set in Schibsted Grotesk. It is used for navigation, controls and short passages.</p>
        <p className="lm-prose mt-4">
          Lesson text is set in Newsreader, a serif designed for long reading on screen. Lines stay under seventy characters, and the extra leading makes dense explanations easier to follow.
        </p>
        <p className="mt-6 font-serif text-2xl">
          <Mark>The highlighter marks the one thing that matters most on a screen.</Mark>
        </p>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button pending>Saving</Button>
          <Button disabled>Disabled</Button>
          <Button variant="link">Link</Button>
        </div>
      </Section>

      <Section title="Form controls">
        <div className="grid max-w-xl gap-5">
          <Field label="Goal" hint="What do you want to be able to do?">
            <Input placeholder="Analyse real-world data with Python" />
          </Field>
          <Field label="Email address" error="Enter a valid email address">
            <Input defaultValue="not-an-email" />
          </Field>
          <Field label="Details">
            <Textarea />
          </Field>
          <Field label="Subject">
            <Select defaultValue="m">
              <option value="m">Mathematics</option>
              <option value="p">Physics</option>
            </Select>
          </Field>
          <Checkbox label="Show streaks and achievements" description="They only reward demonstrated progress." />
          <ChoiceGroup name="demo" legend="Explanation style" defaultValue="a" columns={2} options={[{ value: 'a', label: 'Balanced', hint: 'Clear with some depth.' }, { value: 'b', label: 'Examples first', hint: 'Concrete before abstract.' }]} />
        </div>
      </Section>

      <Section title="Feedback">
        <div className="grid gap-4">
          <Notice title="Saved">Your preferences were updated.</Notice>
          <Notice tone="success" title="Check your email">We sent a sign-in link.</Notice>
          <Notice tone="error">We couldn’t send the sign-in email. Check the address and try again.</Notice>
          <div className="flex items-center gap-3">
            <Spinner label="Loading" /> <Badge>Paused</Badge> <Badge tone="accent">AI-assisted</Badge> <Badge tone="mark">Due today</Badge>
          </div>
          <Skeleton className="h-6 w-2/3" />
          <EmptyState title="No current goals" action={<Button>Add a goal</Button>}>Add a goal to give Lumen something to work toward.</EmptyState>
          <ErrorState action={<Button>Try again</Button>}>Something went wrong while loading this page.</ErrorState>
        </div>
      </Section>

      <Section title="Dialog">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Open dialog</Button>
          </DialogTrigger>
          <DialogContent title="Delete this goal?" description="It will be permanently deleted.">
            <div className="flex justify-end gap-3">
              <DialogClose asChild>
                <Button variant="secondary">Keep goal</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="danger">Delete goal</Button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      </Section>
    </main>
  );
}
