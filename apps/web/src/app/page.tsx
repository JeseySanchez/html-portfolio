import { Button, Mark, Notice } from '@lumen/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Wordmark } from '@/components/shell/wordmark';
import { getSessionUser } from '@/server/session';

const steps = [
  { title: 'Set a goal', body: 'Describe what you want to be able to do, in your own words. Lumen turns it into a clear target level.' },
  { title: 'Follow a path made for you', body: 'Lessons start where you are, skip what you already know, and teach the way you learn best.' },
  { title: 'Practise and get tested', body: 'Quizzes, explanations and spaced reviews show what you actually understand.' },
  { title: 'Keep what you learn', body: 'Mastery is earned with evidence and checked again over time, so nothing quietly fades.' },
];

export default async function LandingPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  if (await getSessionUser()) redirect('/home');
  const { deleted } = await searchParams;

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-6 sm:px-10">
      <header className="flex items-center justify-between py-6">
        <Wordmark />
        <Button asChild variant="ghost" size="sm">
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </header>

      <main className="flex-1 pb-24">
        {deleted && (
          <Notice tone="success" title="Your account was deleted" className="mb-10 max-w-xl">
            Your profile, goals and learning history have been permanently removed.
          </Notice>
        )}
        <section className="grid gap-14 pt-10 md:grid-cols-[1.25fr_1fr] md:items-end md:pt-20">
          <div>
            <h1 className="max-w-[14ch] text-[clamp(2.5rem,6vw,4.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
              Learn anything, all the way to real skill.
            </h1>
            <p className="mt-6 max-w-[52ch] text-lg text-ink-muted">
              Lumen builds a learning path around your goal, teaches it the way you learn best, and only counts something as learned once you can show it.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/sign-in">Start learning</Link>
              </Button>
            </div>
          </div>

          <figure aria-label="Example of how Lumen tracks a learner’s progress" className="rounded-panel border border-line bg-surface p-6 sm:p-7">
            <figcaption className="text-sm text-ink-muted">Example: a learner studying Python</figcaption>
            <ul className="mt-5 space-y-3 text-[0.95rem]">
              <li className="flex justify-between gap-4 border-b border-line pb-3">
                <span>Variables</span>
                <span className="text-success">Mastered</span>
              </li>
              <li className="flex justify-between gap-4 border-b border-line pb-3">
                <span>Conditional statements</span>
                <span className="text-ink-muted">Proficient</span>
              </li>
              <li className="flex justify-between gap-4 pb-1">
                <span>For loops</span>
                <span className="text-danger">Needs practice</span>
              </li>
            </ul>
            <p className="mt-6 font-serif text-xl leading-snug">
              <Mark draw>Practise for loops before moving on to while loops.</Mark>
            </p>
            <p className="mt-2 text-sm text-ink-muted">You missed 3 of your last 4 loop questions, and the next lesson builds on them.</p>
          </figure>
        </section>

        <section aria-labelledby="how" className="mt-28 border-t border-line pt-12">
          <h2 id="how" className="text-2xl font-semibold">
            How Lumen works
          </h2>
          <ol className="mt-10 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, i) => (
              <li key={step.title}>
                <span aria-hidden className="font-serif text-3xl text-accent">
                  {i + 1}
                </span>
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-ink-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-line py-8 text-sm text-ink-muted">
        Lumen is in early access and open to adults (18+). AI-generated material is always labelled.
      </footer>
    </div>
  );
}
