import { goalsService } from '@lumen/core';
import { levelName, todayIn } from '@lumen/core/domain';
import { Badge, EmptyState } from '@lumen/ui';
import type { Metadata } from 'next';
import { createGoalAction } from '@/actions/goals';
import { GoalEditor } from '@/components/goals/goal-editor';
import { GoalRowActions } from '@/components/goals/goal-row-actions';
import { formatDate } from '@/lib/time';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Goals' };

const STATUS_LABEL = { active: 'Active', paused: 'Paused', achieved: 'Achieved', archived: 'Archived' } as const;

export default async function GoalsPage() {
  const { user, profile } = await requireOnboardedUser();
  const [subjects, all] = await Promise.all([
    goalsService.listSubjects(serviceContext(), user.id),
    goalsService.listGoals(serviceContext(), user.id, ['active', 'paused', 'achieved', 'archived']),
  ]);
  const current = all.filter((g) => g.status === 'active' || g.status === 'paused');
  const past = all.filter((g) => g.status === 'achieved' || g.status === 'archived');

  return (
    <>
      <h1 className="text-3xl font-semibold">Goals</h1>
      <p className="mt-3 max-w-[60ch] text-ink-muted">Your goals decide what Lumen teaches you next. Your first active goal is your focus on Home.</p>

      <section aria-labelledby="current" className="mt-12">
        <h2 id="current" className="text-lg font-semibold">
          Current goals
        </h2>
        {current.length ? (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {current.map((g) => (
              <li key={g.id} className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {g.title} {g.status === 'paused' && <Badge className="ml-1 align-middle">Paused</Badge>}
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">
                    {levelName(g.current_level)} to {levelName(g.target_level)}
                    {g.subject_name ? ` in ${g.subject_name}` : ''}
                    {g.deadline ? `, by ${formatDate(g.deadline)}` : ''}
                  </p>
                </div>
                <GoalRowActions goalId={g.id} title={g.title} status={g.status} canPlan={aiEnabled()} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No current goals" className="mt-4">
            Add a goal below to give Lumen something to work toward.
          </EmptyState>
        )}
      </section>

      <section aria-labelledby="add" className="mt-14 max-w-2xl">
        <h2 id="add" className="text-lg font-semibold">
          Add a goal
        </h2>
        <div className="mt-5">
          <GoalEditor action={createGoalAction} submitLabel="Add goal" subjects={subjects.map((s) => ({ id: s.id, name: s.name }))} aiEnabled={aiEnabled()} minDate={todayIn(profile.timezone)} />
        </div>
      </section>

      {past.length > 0 && (
        <section aria-labelledby="past" className="mt-14">
          <h2 id="past" className="text-lg font-semibold">
            Achieved and archived
          </h2>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {past.map((g) => (
              <li key={g.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <p>
                  {g.title} <Badge tone={g.status === 'achieved' ? 'accent' : 'neutral'} className="ml-1 align-middle">{STATUS_LABEL[g.status]}</Badge>
                </p>
                <GoalRowActions goalId={g.id} title={g.title} status={g.status} canPlan={aiEnabled()} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
