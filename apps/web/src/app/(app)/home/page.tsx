import { curriculumService, homeService, nextMovesService } from '@lumen/core';
import { levelName } from '@lumen/core/domain';
import { Button, EmptyState, Mark } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PathsList, ResumeLesson, ReviewsPanel } from '@/components/home/panels';
import { WeekPanel } from '@/components/home/week';
import { NextMoves } from '@/components/next-moves/next-moves';
import { GenerationProgress } from '@/components/paths/generation-progress';
import { toGenerationStatus } from '@/lib/paths';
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
  const [moves, home] = await Promise.all([activePath ? nextMovesService.getNextMoves(ctx, user.id, activePath.id, { canGenerate: canPlan }) : null, homeService.getHome(ctx, user.id)]);
  // The lesson in progress, unless the next move already sends the learner there.
  const topTarget = moves?.actions[0]?.target;
  const resume = home.resume && !(topTarget && 'lessonId' in topTarget && topTarget.lessonId === home.resume.lessonId) ? home.resume : null;
  const now = ctx.now().getTime();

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
        ) : activePath && moves ? (
          <div className="mt-4">
            <NextMoves view={moves} headingLevel="h3" label={activePath.title} />
            <Link href={`/paths/${activePath.id}`} className="mt-3 inline-block text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
              See the whole path
            </Link>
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

      {resume && (
        <div className="mt-4">
          <ResumeLesson resume={resume} />
        </div>
      )}

      <div className="mt-10 grid items-start gap-4 md:grid-cols-[3fr_2fr]">
        <WeekPanel week={home.week} streak={home.streak} />
        <ReviewsPanel reviews={home.reviews} now={now} />
      </div>

      {home.paths.length > 0 && (
        <div className="mt-10">
          <PathsList paths={home.paths} />
        </div>
      )}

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
