import { assessmentsService, curriculumService, learnerService, lessonsService, nextMovesService, ServiceError } from '@lumen/core';
import { levelName } from '@lumen/core/domain';
import { Badge } from '@lumen/ui';
import { CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { QuizSection } from '@/components/assessments/quiz-section';
import { UnderstandingSummary } from '@/components/learner/understanding';
import { NextMoves } from '@/components/next-moves/next-moves';
import { AcceptPathButton, ItemControls, PathTextEditor, RemovePathButton } from '@/components/paths/draft-controls';
import { LESSON_KIND_LABEL, plural } from '@/lib/paths';
import { formatMinutes } from '@/lib/time';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(id: string) {
  const { user, profile } = await requireOnboardedUser();
  const path = await curriculumService.getPath(serviceContext(), user.id, id).catch((error) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
  const progress = path.status === 'draft' ? null : await lessonsService.getPathProgress(serviceContext(), user.id, path);
  const tests =
    path.status === 'active'
      ? new Map(
          await Promise.all(
            path.modules.map(async (m) => [m.id, await assessmentsService.getScopeSummary(serviceContext(), user.id, { kind: 'module_test', moduleId: m.id })] as const),
          ),
        )
      : null;
  const understanding = path.status === 'active' ? await learnerService.getPathUnderstanding(serviceContext(), user.id, path.id) : null;
  return { path, progress, tests, understanding, userId: user.id, timeZone: profile.timezone };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { path } = await load((await params).id);
  return { title: path.title };
}

export default async function PathPage({ params }: { params: Promise<{ id: string }> }) {
  const { path, progress, tests, understanding, userId, timeZone } = await load((await params).id);
  // Not in load(): generateMetadata calls that too, and this logs what it shows.
  const nextMoves = path.status === 'active' ? await nextMovesService.getNextMoves(serviceContext(), userId, path.id, { canGenerate: aiEnabled() }) : null;
  const canGenerate = aiEnabled();
  const draft = path.status === 'draft';
  const lessonCount = path.modules.reduce((n, m) => n + m.lessons.length, 0);
  let lessonNumber = 0;

  return (
    <>
      <Link href="/paths" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
        Learning paths
      </Link>

      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          {draft && <Badge tone="mark">Draft</Badge>}
          {path.status === 'archived' && <Badge>Archived</Badge>}
          <Badge tone="accent">AI-assisted</Badge>
        </div>
        <h1 className="mt-3 max-w-[30ch] text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">{path.title}</h1>
        {path.description && <p className="mt-3 max-w-[65ch] text-ink-muted">{path.description}</p>}
        <p className="mt-4 text-sm text-ink-muted">
          From {levelName(path.level_from)} to {levelName(path.level_to)}
          {path.subject_name ? ` in ${path.subject_name}` : ''}. {plural(path.modules.length, 'module')}, {plural(lessonCount, 'lesson')}, about{' '}
          {formatMinutes(path.estimated_minutes)} in total.
          {path.goal_title && (
            <>
              {' '}
              For your goal <span className="text-ink">{path.goal_title}</span>.
            </>
          )}
          {path.notebook_id && (
            <>
              {' '}
              Taught from your notebook{' '}
              <Link href={`/notebooks/${path.notebook_id}`} className="font-medium text-ink underline-offset-4 hover:underline">
                {path.notebook_title}
              </Link>
              , each lesson citing its sources.
            </>
          )}
        </p>
        {draft && (
          <div className="mt-2">
            <PathTextEditor pathId={path.id} title={path.title} description={path.description} />
          </div>
        )}
      </header>

      {draft && (
        <section aria-labelledby="review" className="mt-8 rounded-panel border border-line bg-surface p-5 sm:p-6">
          <h2 id="review" className="font-semibold">
            Review your draft
          </h2>
          <p className="mt-2 max-w-[65ch] text-ink-muted">
            This plan was drafted with AI from what you told us. Rename, reorder or remove anything that doesn’t fit. When it looks right, start the path. After that,
            the lesson plan is fixed so your progress stays meaningful.
          </p>
          <div className="mt-5 flex flex-wrap items-start gap-3">
            <AcceptPathButton pathId={path.id} />
            <RemovePathButton pathId={path.id} title={path.title} mode="delete-draft" />
          </div>
        </section>
      )}

      {progress && path.status === 'active' && (
        <section aria-labelledby="progress" className="mt-8 rounded-panel border border-line bg-surface p-5 sm:p-6">
          <h2 id="progress" className="sr-only">
            Your progress
          </h2>
          <p className="font-medium">
            {progress.completedCount === 0
              ? 'You haven’t started yet.'
              : progress.nextLessonId
                ? `${progress.completedCount} of ${plural(progress.total, 'lesson')} read.`
                : `You’ve read all ${plural(progress.total, 'lesson')}.`}
          </p>
          <div
            className="mt-3 h-1.5 max-w-md overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-label="Lessons read"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.completedCount}
          >
            <div className="h-full rounded-full bg-accent" style={{ width: `${(progress.completedCount / Math.max(1, progress.total)) * 100}%` }} />
          </div>
          <p className="mt-3 text-sm text-ink-muted">Reading a lesson isn’t the same as mastering it. Quizzes show what has settled.</p>
        </section>
      )}
      {nextMoves && (
        <div className="mt-4">
          <NextMoves view={nextMoves} />
        </div>
      )}
      {understanding && <UnderstandingSummary view={understanding} />}

      {path.prerequisites.length > 0 && (
        <section aria-labelledby="before" className="mt-10">
          <h2 id="before" className="text-lg font-semibold">
            Before you start
          </h2>
          <p className="mt-1 text-sm text-ink-muted">This path assumes you already know:</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {path.prerequisites.map((c) => (
              <li key={c.id} className="rounded-control border border-line px-2.5 py-1 text-sm" title={c.summary ?? undefined}>
                {c.name}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ol className="mt-10 space-y-12" aria-label="Modules">
        {path.modules.map((m, mi) => (
          <li key={m.id} aria-labelledby={`module-${m.id}`}>
            <div className="flex items-start justify-between gap-4 border-b border-line pb-3">
              <div className="min-w-0">
                <p className="text-sm text-ink-muted">Module {mi + 1}</p>
                <h2 id={`module-${m.id}`} className="mt-0.5 text-xl font-semibold">
                  {m.title}
                  {m.milestone && (
                    <Badge tone="accent" className="ml-2 align-middle">
                      Milestone
                    </Badge>
                  )}
                </h2>
                {m.summary && <p className="mt-1 max-w-[65ch] text-ink-muted">{m.summary}</p>}
              </div>
              {draft && <ItemControls pathId={path.id} type="module" id={m.id} title={m.title} isFirst={mi === 0} isLast={mi === path.modules.length - 1} />}
            </div>

            <ol className="divide-y divide-line">
              {m.lessons.map((l, li) => {
                lessonNumber++;
                const read = progress?.byLesson.get(l.id) === 'completed';
                return (
                  <li key={l.id} className="flex items-start justify-between gap-4 py-4">
                    <div className="flex min-w-0 gap-4">
                      <span className="flex w-6 shrink-0 justify-end pt-0.5 text-sm text-ink-muted tabular-nums" aria-hidden>
                        {read ? <CircleCheck className="size-5 text-success" /> : lessonNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium">
                          {draft ? (
                            l.title
                          ) : (
                            <Link href={`/lessons/${l.id}`} className="underline-offset-4 hover:text-accent hover:underline">
                              {l.title}
                            </Link>
                          )}
                          {read && <span className="sr-only"> (read)</span>}
                          {l.kind !== 'lesson' && <Badge className="ml-2 align-middle">{LESSON_KIND_LABEL[l.kind]}</Badge>}
                        </p>
                        <p className="mt-0.5 text-sm text-ink-muted">About {formatMinutes(l.est_minutes)}</p>
                        {l.objectives.length > 0 && (
                          <details className="group mt-2 text-sm">
                            <summary className="cursor-pointer text-ink-muted marker:text-ink-subtle hover:text-ink">What you’ll be able to do</summary>
                            <ul className="mt-2 space-y-2 pl-4">
                              {l.objectives.map((o) => (
                                <li key={o.id} className="list-disc">
                                  {o.statement}
                                  {o.concepts.length > 0 && <span className="block text-ink-muted">Concepts: {o.concepts.map((c) => c.name).join(', ')}</span>}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    </div>
                    {draft && <ItemControls pathId={path.id} type="lesson" id={l.id} title={l.title} isFirst={li === 0} isLast={li === m.lessons.length - 1} />}
                  </li>
                );
              })}
            </ol>
            {tests?.get(m.id) && (
              <section aria-labelledby={`test-${m.id}`} className="mt-2 rounded-panel bg-sunken px-4 py-4 sm:px-5">
                <h3 id={`test-${m.id}`} className="font-medium">
                  Module test
                </h3>
                <p className="mt-0.5 mb-3 text-sm text-ink-muted">Ten questions across this module’s lessons.</p>
                <QuizSection scope={{ kind: 'module_test', moduleId: m.id }} pathId={path.id} summary={tests.get(m.id)!} canGenerate={canGenerate} compact />
              </section>
            )}
          </li>
        ))}
      </ol>

      {path.status === 'active' && (
        <section aria-labelledby="manage" className="mt-14 border-t border-line pt-8">
          <h2 id="manage" className="text-lg font-semibold">
            Manage this path
          </h2>
          <p className="mt-1 text-sm text-ink-muted">{path.accepted_at ? `Started ${path.accepted_at.toLocaleDateString('en-GB', { dateStyle: 'long', timeZone })}.` : null}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <RemovePathButton pathId={path.id} title={path.title} mode="archive" />
            <RemovePathButton pathId={path.id} title={path.title} mode="delete" />
          </div>
        </section>
      )}
      {path.status === 'archived' && (
        <div className="mt-14 border-t border-line pt-8">
          <RemovePathButton pathId={path.id} title={path.title} mode="delete" />
        </div>
      )}
    </>
  );
}
