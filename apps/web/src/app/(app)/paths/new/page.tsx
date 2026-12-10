import { randomUUID } from 'node:crypto';
import { catalogueService, curriculumService, goalsService } from '@lumen/core';
import { Button, Notice } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PathRequestForm, type PathRequestDefaults } from '@/components/paths/path-request-form';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Plan a learning path' };

export default async function NewPathPage({ searchParams }: { searchParams: Promise<{ goal?: string; subject?: string }> }) {
  const { user } = await requireOnboardedUser();
  const params = await searchParams;

  if (!aiEnabled()) {
    return (
      <>
        <h1 className="text-3xl font-semibold">Plan a learning path</h1>
        <Notice className="mt-8 max-w-2xl" title="Planning new paths is unavailable">
          Path planning uses AI, which isn’t set up on this server yet.
        </Notice>
      </>
    );
  }

  const ctx = serviceContext();
  const [generations, goals, subjects] = await Promise.all([
    curriculumService.listGenerations(ctx, user.id),
    goalsService.listGoals(ctx, user.id, ['active', 'paused']),
    catalogueService.listSubjects(ctx, user.id),
  ]);
  const running = generations.find((g) => g.status === 'queued' || g.status === 'running');
  if (running) redirect(`/paths/generating/${running.id}`);

  const goal = goals.find((g) => g.id === params.goal);
  const subject = subjects.find((s) => s.id === params.subject || s.slug === params.subject);
  const defaults: PathRequestDefaults = goal
    ? {
        topic: goal.title,
        goalId: goal.id,
        subjectId: goal.subject_id ?? '',
        currentLevel: String(goal.current_level),
        targetLevel: String(Math.max(goal.target_level, Math.min(5, goal.current_level + 1))),
      }
    : { topic: '', goalId: '', subjectId: subject?.id ?? '', currentLevel: '0', targetLevel: '2' };

  return (
    <>
      <h1 className="text-3xl font-semibold">Plan a learning path</h1>
      <p className="mt-3 max-w-[60ch] text-ink-muted">
        Lumen drafts a sequence of modules and lessons that starts where you are. Nothing starts until you’ve reviewed it.
      </p>
      <div className="mt-10 max-w-2xl">
        <PathRequestForm
          defaults={defaults}
          requestKey={randomUUID()}
          goals={goals.map((g) => ({ id: g.id, title: g.title, subjectId: g.subject_id, currentLevel: g.current_level, targetLevel: g.target_level }))}
          subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
        />
      </div>
      <p className="mt-8 text-sm text-ink-muted">
        Changed your mind?{' '}
        <Button asChild variant="link" className="text-sm">
          <Link href="/paths">Back to your paths</Link>
        </Button>
      </p>
    </>
  );
}
