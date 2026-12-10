import { curriculumService } from '@lumen/core';
import { levelName } from '@lumen/core/domain';
import { Badge, Button, EmptyState, Notice } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { GenerationProgress } from '@/components/paths/generation-progress';
import { plural, toGenerationStatus } from '@/lib/paths';
import { formatMinutes } from '@/lib/time';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Learning paths' };

export default async function PathsPage() {
  const { user } = await requireOnboardedUser();
  const [paths, generations] = await Promise.all([curriculumService.listPaths(serviceContext(), user.id), curriculumService.listGenerations(serviceContext(), user.id)]);
  const drafts = paths.filter((p) => p.status === 'draft');
  const active = paths.filter((p) => p.status === 'active');
  const canPlan = aiEnabled();
  const busy = generations.some((g) => g.status === 'queued' || g.status === 'running');

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold">Learning paths</h1>
          <p className="mt-3 max-w-[60ch] text-ink-muted">A path is your step-by-step plan from where you are to where you want to be. You review every plan before it starts.</p>
        </div>
        {canPlan && !busy && (
          <Button asChild>
            <Link href="/paths/new">Plan a new path</Link>
          </Button>
        )}
      </div>

      {!canPlan && (
        <Notice className="mt-8" title="Planning new paths is unavailable">
          Path planning uses AI, which isn’t set up on this server yet. Paths you already have still work.
        </Notice>
      )}

      {generations.length > 0 && (
        <section aria-labelledby="preparing" className="mt-12">
          <h2 id="preparing" className="text-lg font-semibold">
            Being prepared
          </h2>
          <ul className="mt-4 space-y-4">
            {generations.map((g) => (
              <li key={g.id}>
                <GenerationProgress jobId={g.id} initial={toGenerationStatus(g)} onSuccess="refresh" />
              </li>
            ))}
          </ul>
        </section>
      )}

      {drafts.length > 0 && (
        <section aria-labelledby="drafts" className="mt-12">
          <h2 id="drafts" className="text-lg font-semibold">
            Waiting for your review
          </h2>
          <PathList paths={drafts} />
        </section>
      )}

      <section aria-labelledby="active" className="mt-12">
        <h2 id="active" className="text-lg font-semibold">
          Active paths
        </h2>
        {active.length > 0 ? (
          <PathList paths={active} />
        ) : (
          <EmptyState
            className="mt-4"
            title={drafts.length > 0 ? 'Start a draft to make it active' : 'No paths yet'}
            action={
              canPlan && !busy && drafts.length === 0 ? (
                <Button asChild>
                  <Link href="/paths/new">Plan your first path</Link>
                </Button>
              ) : undefined
            }
          >
            {drafts.length > 0
              ? 'Open a draft above, adjust anything you like, then start it.'
              : 'Tell Lumen what you want to learn and where you’re starting from. You’ll get a draft plan to review.'}
          </EmptyState>
        )}
      </section>
    </>
  );
}

function PathList({ paths }: { paths: Awaited<ReturnType<typeof curriculumService.listPaths>> }) {
  return (
    <ul className="mt-4 divide-y divide-line border-y border-line">
      {paths.map((p) => (
        <li key={p.id}>
          <Link href={`/paths/${p.id}`} className="group flex flex-col gap-1 py-5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
            <span className="min-w-0">
              <span className="font-semibold group-hover:text-accent group-hover:underline group-hover:underline-offset-4">{p.title}</span>
              {p.status === 'draft' && (
                <Badge tone="mark" className="ml-2 align-middle">
                  Draft
                </Badge>
              )}
              <span className="mt-1 block text-sm text-ink-muted">
                {levelName(p.level_from)} to {levelName(p.level_to)}
                {p.subject_name ? ` in ${p.subject_name}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-sm text-ink-muted tabular-nums">
              {plural(Number(p.module_count), 'module')}, {plural(Number(p.lesson_count), 'lesson')}, about {formatMinutes(p.estimated_minutes)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
