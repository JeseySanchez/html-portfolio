import { asSystem, asUser, goals, ops, profiles, userExport } from '@lumen/db';
import {
  onboardingInputSchema,
  preferencesInputSchema,
  profileInputSchema,
  RATE_LIMITS,
  todayIn,
} from '../domain';
import { ServiceError, validationError, type ServiceContext } from './context';
import { purgeLearnerFiles } from './research';

export async function getAccountState(ctx: ServiceContext, userId: string) {
  return asUser(ctx.db, userId, async (tx) => {
    const [profile, preferences, activeGoals] = await Promise.all([
      profiles.getProfile(tx, userId),
      profiles.getPreferences(tx, userId),
      goals.listGoals(tx, userId),
    ]);
    if (!profile || !preferences) throw new ServiceError('not_found', 'Account not found');
    return { profile, preferences, goals: activeGoals, onboarded: profile.onboarded_at !== null };
  });
}

/** Completes onboarding atomically: profile, age attestation, preferences, and the first goal. */
export async function completeOnboarding(ctx: ServiceContext, userId: string, raw: unknown) {
  const tz = typeof raw === 'object' && raw && 'timezone' in raw && typeof raw.timezone === 'string' ? raw.timezone : 'UTC';
  const parsed = onboardingInputSchema(todayIn(tz, ctx.now())).safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;

  return asUser(ctx.db, userId, async (tx) => {
    const existing = await profiles.getProfile(tx, userId);
    if (!existing) throw new ServiceError('not_found', 'Account not found');
    if (existing.onboarded_at) throw new ServiceError('conflict', 'Onboarding is already complete');

    const now = ctx.now();
    await profiles.updateProfile(tx, userId, {
      display_name: input.displayName,
      timezone: input.timezone,
      age_band: 'adult',
      age_attested_at: now,
    });
    await profiles.updatePreferences(tx, userId, {
      explanation_style: input.explanationStyle,
      weekly_minutes_target: input.weeklyMinutesTarget,
      session_length_min: input.sessionLengthMin,
      gamification_enabled: input.gamificationEnabled,
    });
    const goal = await goals.createGoal(tx, userId, {
      title: input.goal.title,
      description: input.goal.description,
      subject_id: input.goal.subjectId,
      current_level: input.goal.currentLevel,
      target_level: input.goal.targetLevel,
      deadline: input.goal.deadline,
    });
    await profiles.updateProfile(tx, userId, { onboarded_at: now });
    return { goalId: goal.id };
  });
}

export async function updateProfile(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = profileInputSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  return asUser(ctx.db, userId, (tx) =>
    profiles.updateProfile(tx, userId, { display_name: parsed.data.displayName, timezone: parsed.data.timezone }),
  );
}

export async function updatePreferences(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = preferencesInputSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const p = parsed.data;
  return asUser(ctx.db, userId, (tx) =>
    profiles.updatePreferences(tx, userId, {
      explanation_style: p.explanationStyle,
      weekly_minutes_target: p.weeklyMinutesTarget,
      session_length_min: p.sessionLengthMin,
      gamification_enabled: p.gamificationEnabled,
      reduced_motion: p.reducedMotion,
      font_scale: p.fontScale,
      theme: p.theme,
      desired_retention: p.desiredRetention,
    }),
  );
}

/** Builds the user's data export (rate limited) and records the request. */
export async function exportAccountData(ctx: ServiceContext, userId: string) {
  const allowed = await ops.consumeRateLimit(ctx.db, { userId, action: 'data_export', ...RATE_LIMITS.data_export });
  if (!allowed) throw new ServiceError('rate_limited', 'You have requested several exports recently. Please try again tomorrow.');

  const request = await asSystem(ctx.db, (tx) => ops.createDataRequest(tx, userId, 'export'));
  try {
    const data = await asUser(ctx.db, userId, (tx) => userExport.collectUserData(tx, userId));
    await asSystem(ctx.db, async (tx) => {
      await ops.finishDataRequest(tx, request.id, { ok: true });
      await ops.recordAudit(tx, { actorId: userId, action: 'account.export', targetType: 'user', targetId: userId });
    });
    return data;
  } catch (error) {
    await asSystem(ctx.db, (tx) => ops.finishDataRequest(tx, request.id, { ok: false, error: 'export_failed' }));
    throw error;
  }
}

/**
 * Permanently deletes the account. `deleteAuthUser` removes the identity from the auth provider;
 * every user-owned row cascades from auth.users (verified by schema tests).
 */
export async function deleteAccount(
  ctx: ServiceContext,
  userId: string,
  confirmation: string,
  deleteAuthUser: (userId: string) => Promise<void>,
) {
  if (confirmation.trim().toUpperCase() !== 'DELETE') {
    throw new ServiceError('validation', 'Type DELETE to confirm.', { confirmation: ['Type DELETE to confirm.'] });
  }
  const request = await asSystem(ctx.db, async (tx) => {
    const r = await ops.createDataRequest(tx, userId, 'deletion');
    await ops.recordAudit(tx, { actorId: userId, action: 'account.delete_requested', targetType: 'user', targetId: userId });
    return r;
  });
  try {
    // Stored files first: once the account is gone, nothing links them to it. A failure here
    // leaves a purge job rather than blocking the deletion.
    await purgeLearnerFiles(ctx, userId);
    await deleteAuthUser(userId);
    await asSystem(ctx.db, async (tx) => {
      await ops.finishDataRequest(tx, request.id, { ok: true });
      await ops.recordAudit(tx, { actorId: null, action: 'account.deleted', targetType: 'user', targetId: userId });
    });
  } catch (error) {
    await asSystem(ctx.db, (tx) => ops.finishDataRequest(tx, request.id, { ok: false, error: 'auth_delete_failed' }));
    throw error;
  }
}
