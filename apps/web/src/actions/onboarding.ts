'use server';
import { account } from '@lumen/core';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';

export async function completeOnboardingAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const f = formObject(form);
  try {
    await account.completeOnboarding(serviceContext(), user.id, {
      displayName: f.displayName ?? '',
      timezone: f.timezone ?? '',
      isAdult: f.isAdult === 'on',
      explanationStyle: f.explanationStyle ?? '',
      weeklyMinutesTarget: f.weeklyMinutesTarget ?? '',
      sessionLengthMin: f.sessionLengthMin ?? '',
      gamificationEnabled: f.gamificationEnabled === 'on',
      goal: {
        title: f.title ?? '',
        description: f.description ?? '',
        subjectId: f.subjectId ?? '',
        currentLevel: f.currentLevel ?? '',
        targetLevel: f.targetLevel ?? '',
        deadline: f.deadline ?? '',
      },
    });
  } catch (error) {
    return toErrorState(error);
  }
  redirect('/home');
}
