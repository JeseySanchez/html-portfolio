import { AiError, goalRefinementPrompt } from '@lumen/ai';
import { asSystem, asUser, goals, ops, profiles, subjects } from '@lumen/db';
import {
  DEFAULT_MONTHLY_AI_BUDGET_USD,
  goalInputSchema,
  isOverBudget,
  normalizeGoalSuggestion,
  quotaPeriodStart,
  RATE_LIMITS,
  todayIn,
  type GoalSuggestion,
} from '../domain';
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
  if (!ctx.createTextModel) throw new ServiceError('ai_unavailable', 'AI suggestions are not available right now.');

  const period = quotaPeriodStart(ctx.now());
  const quota = await ops.getQuota(ctx.db, userId, period);
  if (quota && isOverBudget(quota.credits_used, quota.credits_limit)) {
    throw new ServiceError('quota_exceeded', 'You have reached this month’s AI usage limit.');
  }
  const allowed = await ops.consumeRateLimit(ctx.db, { userId, action: 'ai_goal_refinement', ...RATE_LIMITS.ai_goal_refinement });
  if (!allowed) throw new ServiceError('rate_limited', 'Too many suggestions in a short time. Please wait a few minutes.');

  const catalogue = await asUser(ctx.db, userId, (tx) => subjects.listSubjects(tx));
  const model = ctx.createTextModel(async (record) => {
    await asSystem(ctx.db, async (tx) => {
      await ops.recordAiRequest(tx, {
        user_id: userId,
        feature: record.feature,
        provider: record.provider,
        model: record.model,
        prompt_id: record.promptId,
        prompt_version: record.promptVersion,
        input_tokens: record.usage.inputTokens,
        output_tokens: record.usage.outputTokens,
        cache_read_tokens: record.usage.cacheReadTokens,
        cache_write_tokens: record.usage.cacheWriteTokens,
        cost_usd: record.costUsd,
        latency_ms: record.latencyMs,
        stop_reason: record.stopReason,
        status: record.status,
        error_code: record.errorCode,
      });
      if (record.costUsd > 0) await ops.addQuotaUsage(tx, userId, period, record.costUsd, DEFAULT_MONTHLY_AI_BUDGET_USD);
    });
  });

  try {
    const { data } = await model.generateStructured({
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
    if (error instanceof AiError) {
      const message =
        error.code === 'refused'
          ? 'We couldn’t make a suggestion for that. Try describing what you want to learn differently.'
          : error.retryable
            ? 'The AI service is busy right now. Please try again in a moment.'
            : 'We couldn’t make a suggestion right now. You can fill in the goal yourself.';
      throw new ServiceError('ai_failed', message);
    }
    throw error;
  }
}
