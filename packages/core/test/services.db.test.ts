import { randomUUID } from 'node:crypto';
import type { AiObserver, TextModel } from '@lumen/ai';
import { AiError } from '@lumen/ai';
import { createDb, ops, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { account, goalsService, ServiceError, type ServiceContext } from '../src';

let db: Db;
const now = () => new Date('2026-12-10T12:00:00Z');

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

/** Test-only TextModel double (D-014): replays a canned structured result and reports usage. */
function scriptedModel(result: unknown | AiError) {
  return (observer: AiObserver): TextModel => ({
    provider: 'test',
    async generateStructured(req) {
      const status = result instanceof AiError ? 'error' : 'ok';
      await observer({ feature: req.feature, provider: 'test', model: 'claude-opus-5-5', promptId: req.promptId, promptVersion: req.promptVersion, usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 0.006, latencyMs: 5, stopReason: 'end_turn', status, errorCode: null });
      if (result instanceof AiError) throw result;
      return { data: req.schema.parse(result), record: undefined as never };
    },
    async *streamText() {},
  });
}

const ctx = (createTextModel: ServiceContext['createTextModel'] = null): ServiceContext => ({ db, createTextModel, now });
const onboarding = { displayName: 'Ada', timezone: 'Europe/London', isAdult: true, explanationStyle: 'socratic', weeklyMinutesTarget: 120, sessionLengthMin: 30, gamificationEnabled: false, goal: { title: 'Learn statistics', currentLevel: 0, targetLevel: 3, deadline: '' } };

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('onboarding', () => {
  it('saves profile, preferences and first goal, and marks the account onboarded', async () => {
    const user = await newUser();
    expect((await account.getAccountState(ctx(), user)).onboarded).toBe(false);
    await account.completeOnboarding(ctx(), user, onboarding);
    const state = await account.getAccountState(ctx(), user);
    expect(state.onboarded).toBe(true);
    expect(state.profile.age_band).toBe('adult');
    expect(state.preferences.explanation_style).toBe('socratic');
    expect(state.preferences.gamification_enabled).toBe(false);
    expect(state.goals.map((g) => g.title)).toEqual(['Learn statistics']);
  });

  it('rejects invalid input with field errors and changes nothing', async () => {
    const user = await newUser();
    const error = await account.completeOnboarding(ctx(), user, { ...onboarding, isAdult: false, displayName: '' }).catch((e) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.code).toBe('validation');
    expect(Object.keys(error.fieldErrors)).toEqual(expect.arrayContaining(['isAdult', 'displayName']));
    expect((await account.getAccountState(ctx(), user)).onboarded).toBe(false);
  });

  it('cannot be completed twice', async () => {
    const user = await newUser();
    await account.completeOnboarding(ctx(), user, onboarding);
    await expect(account.completeOnboarding(ctx(), user, onboarding)).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('goals', () => {
  it('creates, updates, archives and deletes only the owner’s goals', async () => {
    const owner = await newUser();
    const other = await newUser();
    const goal = await goalsService.createGoal(ctx(), owner, { title: 'Learn Spanish', currentLevel: 1, targetLevel: 3 });
    await expect(goalsService.updateGoal(ctx(), other, goal.id, { title: 'Hacked', currentLevel: 0, targetLevel: 1 })).rejects.toMatchObject({ code: 'not_found' });
    await expect(goalsService.deleteGoal(ctx(), other, goal.id)).rejects.toMatchObject({ code: 'not_found' });
    const updated = await goalsService.updateGoal(ctx(), owner, goal.id, { title: 'Learn conversational Spanish', currentLevel: 1, targetLevel: 4 });
    expect(updated.target_level).toBe(4);
    await goalsService.setGoalStatus(ctx(), owner, goal.id, 'archived');
    expect(await goalsService.listGoals(ctx(), owner)).toHaveLength(0);
    await goalsService.deleteGoal(ctx(), owner, goal.id);
  });
});

describe('AI goal suggestion', () => {
  const suggestion = { title: 'Statistics for data analysis', summary: 'Use statistics to analyse real data.', subject_slug: 'mathematics', current_level: 0, target_level: 3, first_milestones: ['Compute and interpret mean and median'], clarifying_question: null };

  it('reports unavailability when AI is not configured', async () => {
    const user = await newUser();
    await expect(goalsService.suggestGoal(ctx(null), user, 'I want to learn statistics')).rejects.toMatchObject({ code: 'ai_unavailable' });
  });

  it('returns a normalized suggestion, resolves the subject, records the ledger and charges the quota', async () => {
    const user = await newUser();
    const result = await goalsService.suggestGoal(ctx(scriptedModel(suggestion)), user, 'I want to get into data analysis');
    expect(result.title).toBe('Statistics for data analysis');
    expect(result.subjectId).toMatch(/^[0-9a-f-]{36}$/);
    const ledger = await db.selectFrom('ai_requests').selectAll().where('user_id', '=', user).execute();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ feature: 'goal_refinement', prompt_id: 'goal_refinement', status: 'ok' });
    const quota = await ops.getQuota(db, user, '2026-12-01');
    expect(quota?.credits_used).toBeCloseTo(0.006);
  });

  it('blocks requests once the monthly budget is used up', async () => {
    const user = await newUser();
    await ops.addQuotaUsage(db, user, '2026-12-01', 5, 5);
    await expect(goalsService.suggestGoal(ctx(scriptedModel(suggestion)), user, 'I want to learn statistics')).rejects.toMatchObject({ code: 'quota_exceeded' });
  });

  it('rate limits bursts', async () => {
    const user = await newUser();
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await goalsService.suggestGoal(ctx(scriptedModel(suggestion)), user, 'I want to learn statistics').then(() => 'ok', (e) => e.code));
    expect(results.filter((r) => r === 'ok')).toHaveLength(10);
    expect(results.at(-1)).toBe('rate_limited');
  });

  it('turns AI failures into a friendly service error', async () => {
    const user = await newUser();
    await expect(goalsService.suggestGoal(ctx(scriptedModel(new AiError('refused', 'x'))), user, 'something')).rejects.toMatchObject({ code: 'ai_failed' });
  });

  it('validates the learner text length', async () => {
    const user = await newUser();
    await expect(goalsService.suggestGoal(ctx(scriptedModel(suggestion)), user, 'hi')).rejects.toMatchObject({ code: 'validation' });
  });
});

describe('account data', () => {
  it('exports the user’s own data and records the request', async () => {
    const user = await newUser();
    await account.completeOnboarding(ctx(), user, onboarding);
    const data = await account.exportAccountData(ctx(), user);
    expect(data.format).toBe('lumen-export');
    expect(data.profile?.user_id).toBe(user);
    expect(data.learning_goals).toHaveLength(1);
    const reqs = await db.selectFrom('data_requests').selectAll().where('user_id', '=', user).execute();
    expect(reqs[0]).toMatchObject({ kind: 'export', status: 'completed' });
  });

  it('deletes the account and all user rows after confirmation', async () => {
    const user = await newUser();
    await account.completeOnboarding(ctx(), user, onboarding);
    await expect(account.deleteAccount(ctx(), user, 'nope', async () => {})).rejects.toMatchObject({ code: 'validation' });
    await account.deleteAccount(ctx(), user, 'DELETE', async (id) => {
      await db.deleteFrom('auth.users').where('id', '=', id).execute();
    });
    expect(await db.selectFrom('profiles').select('user_id').where('user_id', '=', user).execute()).toHaveLength(0);
    expect(await db.selectFrom('learning_goals').select('id').where('user_id', '=', user).execute()).toHaveLength(0);
    const audit = await db.selectFrom('audit_log').select('action').where('target_id', '=', user).execute();
    expect(audit.map((a) => a.action)).toEqual(['account.delete_requested', 'account.deleted']);
  });
});
