import { goalsService } from '@lumen/core';
import { todayIn } from '@lumen/core/domain';
import { ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { updateGoalAction } from '@/actions/goals';
import { GoalEditor } from '@/components/goals/goal-editor';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Edit goal' };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function EditGoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { user, profile } = await requireOnboardedUser();
  const ctx = serviceContext();
  const [goal, subjects] = await Promise.all([
    goalsService.getGoal(ctx, user.id, id).catch((error) => {
      if (error instanceof ServiceError && error.code === 'not_found') return null;
      throw error;
    }),
    goalsService.listSubjects(ctx, user.id),
  ]);
  if (!goal) notFound();

  return (
    <div className="max-w-2xl">
      <Link href="/goals" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
        Goals
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Edit goal</h1>
      <div className="mt-8">
        <GoalEditor
          action={updateGoalAction.bind(null, goal.id)}
          initial={{
            title: goal.title,
            description: goal.description ?? '',
            subjectId: goal.subject_id ?? '',
            currentLevel: String(goal.current_level),
            targetLevel: String(goal.target_level),
            deadline: goal.deadline ?? '',
          }}
          submitLabel="Save changes"
          subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
          aiEnabled={aiEnabled()}
          minDate={todayIn(profile.timezone)}
          onCancelHref="/goals"
        />
      </div>
    </div>
  );
}
