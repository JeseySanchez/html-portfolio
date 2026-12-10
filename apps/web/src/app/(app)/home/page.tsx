import { curriculumService, lessonsService } from '@lumen/core';
import { levelName } from '@lumen/core/domain';
import { Button, EmptyState, Mark } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { GenerationProgress } from '@/components/paths/generation-progress';
import { plural, toGenerationStatus } from '@/lib/paths';
import { formatDate, formatMinutes, greeting } from '@/lib/time';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { user, profile, preferences, goals } = await requireOnboardedUser();
  const ctx = serviceContext();
  const [paths, generations] = await Promise.all([curriculumService.listPaths(ctx, user.id), curriculumService.listGenerations(ctx, user.id)]);
  const running = generations.find((g) => g.status === 'queued' || g.status === 'running');
  const canPlan = aiEnabled();
  const active = goals.filter((g) => g.status === 'active');
  const focus = active[0];
  const others = goals.filter((g) => g.id !== focus?.id);
  // Prefer a path tied to the focus goal; otherwise the most recently touched one.
  const forFocus = (status: 'active' | 'draft') => paths.find((p) => p.status === status && p.goal_id === focus?.id) ?? paths.find((p) => p.status === status);
  const activePath = forFocus('active');
  const draftPath = forFocus('draft');
  const next = activePath ? (await lessonsService.nextLessons(ctx, user.id, [activePath.id])).get(activePath.id) : undefined;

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
        {running ? (
          <div className="mt-4">
            <GenerationProgress jobId={running.id} initial={toGenerationStatus(running)} onSuccess="refresh" compact />
          </div>
        ) : activePath ? (
          <div className="mt-4 rounded-panel border border-line bg-surface p-6">
            {next ? (
              <>
                <p className="text-sm text-ink-muted">{next.completedCount === 0 ? 'Start' : 'Continue'} {activePath.title}</p>
                <p className="mt-1 text-xl font-semibold">{next.title}</p>
                <p className="mt-1 text-sm text-ink-muted">
                  {next.completedCount} of {plural(next.total, 'lesson')} read
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <Button asChild>
                    <Link href={`/lessons/${next.lessonId}`}>{next.completedCount === 0 ? 'Start lesson' : 'Continue lesson'}</Link>
                  </Button>
                  <Button asChild variant="ghost">
                    <Link href={`/paths/${activePath.id}`}>See the whole path</Link>
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-xl font-semibold">You’ve read every lesson in {activePath.title}</p>
                <p className="mt-2 max-w-[60ch] text-ink-muted">Reading is the first step. Practice and quizzes to check what you’ve mastered are coming to Lumen next.</p>
                <Button asChild variant="secondary" className="mt-4">
                  <Link href={`/paths/${activePath.id}`}>Open path</Link>
                </Button>
              </>
            )}
          </div>
        ) : draftPath ? (
          <EmptyState
            title="Your draft path is ready to review"
            className="mt-4"
            action={
              <Button asChild>
                <Link href={`/paths/${draftPath.id}`}>Review draft</Link>
              </Button>
            }
          >
            Check <span className="text-ink">{draftPath.title}</span>, change anything that doesn’t fit, then start it.
          </EmptyState>
        ) : focus ? (
          <EmptyState
            title="Plan how you’ll get there"
            className="mt-4"
            action={
              canPlan ? (
                <Button asChild>
                  <Link href={`/paths/new?goal=${focus.id}`}>Plan a path</Link>
                </Button>
              ) : undefined
            }
          >
            {canPlan ? (
              <>
                Lumen can draft a step-by-step path toward <span className="text-ink">{focus.title}</span>. You review it before anything starts.
              </>
            ) : (
              'Path planning uses AI, which isn’t set up on this server yet.'
            )}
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
