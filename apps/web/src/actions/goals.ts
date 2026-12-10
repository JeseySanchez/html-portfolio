'use server';
import { goalsService } from '@lumen/core';
import type { GoalSuggestion } from '@lumen/core/domain';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

function goalFromForm(form: FormData) {
  const f = formObject(form);
  return {
    title: f.title ?? '',
    description: f.description ?? '',
    subjectId: f.subjectId ?? '',
    currentLevel: f.currentLevel ?? '',
    targetLevel: f.targetLevel ?? '',
    deadline: f.deadline ?? '',
  };
}

export async function createGoalAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await goalsService.createGoal(serviceContext(), user.id, goalFromForm(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/goals');
  revalidatePath('/home');
  return { status: 'success', message: 'Goal added' };
}

export async function updateGoalAction(goalId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await goalsService.updateGoal(serviceContext(), user.id, goalId, goalFromForm(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/goals');
  revalidatePath('/home');
  redirect('/goals');
}

const STATUSES = ['active', 'paused', 'achieved', 'archived'] as const;

export async function setGoalStatusAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const goalId = String(form.get('goalId') ?? '');
  const status = String(form.get('status') ?? '');
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return;
  await goalsService.setGoalStatus(serviceContext(), user.id, goalId, status as (typeof STATUSES)[number]).catch((error) => {
    console.error('[goals] status change failed', error);
  });
  revalidatePath('/goals');
  revalidatePath('/home');
}

export async function deleteGoalAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await goalsService.deleteGoal(serviceContext(), user.id, String(form.get('goalId') ?? ''));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/goals');
  revalidatePath('/home');
  return { status: 'success', message: 'Goal deleted' };
}

export async function suggestGoalAction(learnerText: string): Promise<ActionState<GoalSuggestion & { subjectId: string | null }>> {
  const user = await requireUser();
  try {
    const data = await goalsService.suggestGoal(serviceContext(), user.id, learnerText);
    return { status: 'success', data };
  } catch (error) {
    return toErrorState(error);
  }
}
