import { AiError, type AiObserver, type TextModel } from '@lumen/ai';
import { asSystem, ops } from '@lumen/db';
import { DEFAULT_MONTHLY_AI_BUDGET_USD, isOverBudget, quotaPeriodStart, RATE_LIMITS, type RateLimitedAction } from '../domain';
import { ServiceError, type ServiceContext } from './context';

/** Throws unless AI is configured, the user is within this month's budget, and the action's rate limit allows it. */
export async function assertAiAllowed(ctx: ServiceContext, userId: string, action: RateLimitedAction, rateLimitMessage: string) {
  if (!ctx.createTextModel) throw new ServiceError('ai_unavailable', 'AI features are not available right now.');
  await assertWithinBudget(ctx, userId);
  const allowed = await ops.consumeRateLimit(ctx.db, { userId, action, ...RATE_LIMITS[action] });
  if (!allowed) throw new ServiceError('rate_limited', rateLimitMessage);
}

export async function assertWithinBudget(ctx: ServiceContext, userId: string) {
  const quota = await ops.getQuota(ctx.db, userId, quotaPeriodStart(ctx.now()));
  if (quota && isOverBudget(quota.credits_used, quota.credits_limit)) {
    throw new ServiceError('quota_exceeded', 'You have reached this month’s AI usage limit. It resets on the 1st.');
  }
}

/** Records every AI request in the ledger and adds its cost to the user's monthly usage. */
export function ledgerObserver(ctx: ServiceContext, userId: string): AiObserver {
  return async (record) => {
    const period = quotaPeriodStart(ctx.now());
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
  };
}

/** A text model whose usage is billed to `userId`. Throws if AI is not configured. */
export function modelFor(ctx: ServiceContext, userId: string): TextModel {
  if (!ctx.createTextModel) throw new ServiceError('ai_unavailable', 'AI features are not available right now.');
  return ctx.createTextModel(ledgerObserver(ctx, userId));
}

/** Learner-facing wording for an AI failure. Never includes provider details. */
export function aiFailureMessage(error: AiError, subject: string): string {
  if (error.code === 'refused') return `We couldn’t create ${subject} for that request. Try describing it differently.`;
  if (error.retryable) return 'The AI service is busy right now. Please try again in a moment.';
  return `We couldn’t create ${subject} right now. Please try again later.`;
}

export function toServiceAiError(error: unknown, subject: string): unknown {
  return error instanceof AiError ? new ServiceError('ai_failed', aiFailureMessage(error, subject)) : error;
}
