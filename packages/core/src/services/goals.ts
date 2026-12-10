import { goalRefinementPrompt } from '@lumen/ai';
import { asUser, goals, profiles, subjects } from '@lumen/db';
import { goalInputSchema, normalizeGoalSuggestion, todayIn, type GoalSuggestion } from '../domain';
import { assertAiAllowed, modelFor, toServiceAiError } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';

async function today(ctx: ServiceContext, userId: string) {
  const profile = await asUser(ctx.db, userId, (tx) => profiles.getProfile(tx, userId));
  return todayIn(profile?.timezone ?? 'UTC', ctx.now());
}

export type GoalStatus = 'active' | 'paused' | 'achieved' | 'archived';

export async function listGoals(ctx: ServiceContext, userId: string, statuses: GoalStatus[] = ['active', 'paused']) {
  return asUser(ctx.db, userId, (tx) => goals.listGoals(tx, userId, statuses));
}

export async function getGoal(ctx: ServiceContext, userId: string, goalId: string) {
  const all = await listGoals(ctx, userId, ['active', 'paused', 'achieved', 'archived']);
  const goal = all.find((g) => g.id === goalId);
  if (!goal) throw new ServiceError('not_found', 'Goal not found');
  return goal;
}

export async function listSubjects(ctx: ServiceContext, userId: string, query?: string) {
  return asUser(ctx.db, userId, (tx) => subjects.listSubjects(tx, query));
}

export async function createGoal(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = goalInputSchema(await today(ctx, userId)).safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const g = parsed.data;
  return asUser(ctx.db, userId, async (tx) => {
    const active = await goals.listGoals(tx, userId, ['active']);
    if (active.length >= 10) throw new ServiceError('conflict', 'You can have up to 10 active goals. Archive one first.');
    return goals.createGoal(tx, userId, {
      title: g.title,
      description: g.description,
      subject_id: g.subjectId,
      current_level: g.currentLevel,
      target_level: g.targetLevel,
      deadline: g.deadline,
    });
  });
}

export async function updateGoal(ctx: ServiceContext, userId: string, goalId: string, raw: unknown) {
  const parsed = goalInputSchema(await today(ctx, userId)).safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const g = parsed.data;
  const updated = await asUser(ctx.db, userId, (tx) =>
    goals.updateGoal(tx, userId, goalId, {
      title: g.title,
      description: g.description,
      subject_id: g.subjectId,
      current_level: g.currentLevel,
      target_level: g.targetLevel,
      deadline: g.deadline,
    }),
  );
  if (!updated) throw new ServiceError('not_found', 'Goal not found');
  return updated;
}

export async function setGoalStatus(ctx: ServiceContext, userId: string, goalId: string, status: GoalStatus) {
  const updated = await asUser(ctx.db, userId, (tx) => goals.updateGoal(tx, userId, goalId, { status }));
  if (!updated) throw new ServiceError('not_found', 'Goal not found');
  return updated;
}

export async function deleteGoal(ctx: ServiceContext, userId: string, goalId: string) {
  const ok = await asUser(ctx.db, userId, (tx) => goals.deleteGoal(tx, userId, goalId));
  if (!ok) throw new ServiceError('not_found', 'Goal not found');
}

/**
 * AI-assisted goal refinement: rate limited, budget checked, every request recorded in the ledger
 * and charged to the user's monthly quota. Returns a normalized suggestion; nothing is saved
 * until the learner accepts it.
 */
export async function suggestGoal(ctx: ServiceContext, userId: string, learnerText: string): Promise<GoalSuggestion & { subjectId: string | null }> {
  const text = learnerText.trim();
  if (text.length < 5 || text.length > 1000) {
    throw new ServiceError('validation', 'Describe your goal in 5 to 1000 characters.', { learnerText: ['Describe your goal in 5 to 1000 characters.'] });
  }
  await assertAiAllowed(ctx, userId, 'ai_goal_refinement', 'Too many suggestions in a short time. Please wait a few minutes.');

  const catalogue = await asUser(ctx.db, userId, (tx) => subjects.listSubjects(tx));
  try {
    const { data } = await modelFor(ctx, userId).generateStructured({
      feature: goalRefinementPrompt.feature,
      promptId: goalRefinementPrompt.id,
      promptVersion: goalRefinementPrompt.version,
      payload: goalRefinementPrompt.build({ learnerText: text, subjects: catalogue.map((s) => ({ slug: s.slug, name: s.name })) }),
      schema: goalRefinementPrompt.schema,
    });
    const suggestion = normalizeGoalSuggestion(data, new Set(catalogue.map((s) => s.slug)));
    const subjectId = catalogue.find((s) => s.slug === suggestion.subjectSlug)?.id ?? null;
    return { ...suggestion, subjectId };
  } catch (error) {
    throw toServiceAiError(error, 'a suggestion');
  }
}
