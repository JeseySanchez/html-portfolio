import { levelName } from '@lumen/core/domain';
import { Button, EmptyState, Mark } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatMinutes, greeting } from '@/lib/time';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { profile, preferences, goals } = await requireOnboardedUser();
  const active = goals.filter((g) => g.status === 'active');
  const focus = active[0];
  const others = goals.filter((g) => g.id !== focus?.id);

  return (
    <>
      <p className="text-ink-muted">
        {greeting(profile.timezone)}, {profile.display_name}
      </p>

      {focus ? (
        <section aria-labelledby="focus" className="mt-3">
          <h1 id="focus" className="sr-only">
            Your focus
          </h1>
          <p className="max-w-[22ch] text-[clamp(2rem,4.5vw,3rem)] font-semibold leading-[1.08] tracking-[-0.025em]">
            <Mark draw>{focus.title}</Mark>
          </p>
          <p className="mt-4 text-ink-muted">
            {levelName(focus.current_level)} to {levelName(focus.target_level)}
            {focus.subject_name ? ` in ${focus.subject_name}` : ''}
            {focus.deadline ? `, by ${formatDate(focus.deadline)}` : ''}
          </p>
        </section>
      ) : (
        <h1 className="mt-3 text-3xl font-semibold">No active goal</h1>
      )}

      <section aria-labelledby="next" className="mt-14">
        <h2 id="next" className="text-lg font-semibold">
          Your next move
        </h2>
        {focus ? (
          <EmptyState title="Your learning path is on its way" className="mt-4">
            Learning paths, lessons and reviews are being built for Lumen now. When they’re ready, the most useful next step toward{' '}
            <span className="text-ink">{focus.title}</span> will appear here, along with the reason we chose it.
          </EmptyState>
        ) : (
          <EmptyState
            title="Choose what to work toward"
            className="mt-4"
            action={
              <Button asChild>
                <Link href="/goals">Add a goal</Link>
              </Button>
            }
          >
            Everything Lumen suggests starts from your goals. Add one, or resume a paused goal.
          </EmptyState>
        )}
      </section>

      <section aria-labelledby="plan" className="mt-14 grid gap-10 border-t border-line pt-10 sm:grid-cols-2">
        <div>
          <h2 id="plan" className="text-lg font-semibold">
            Your study plan
          </h2>
          <p className="mt-2 text-ink-muted">
            {formatMinutes(preferences.weekly_minutes_target)} a week, in sessions of about {formatMinutes(preferences.session_length_min)}.
          </p>
          <Link href="/settings" className="mt-3 inline-block text-sm text-accent underline-offset-4 hover:underline">
            Change your plan
          </Link>
        </div>
        <div>
          <h2 className="text-lg font-semibold">Other goals</h2>
          {others.length ? (
            <ul className="mt-2 space-y-1.5">
              {others.map((g) => (
                <li key={g.id} className="text-ink-muted">
                  <span className="text-ink">{g.title}</span>
                  {g.status === 'paused' ? ' (paused)' : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-ink-muted">You’re focused on one goal.</p>
          )}
          <Link href="/goals" className="mt-3 inline-block text-sm text-accent underline-offset-4 hover:underline">
            Manage goals
          </Link>
        </div>
      </section>
    </>
  );
}
