import type { Executor } from '../client';
import { getPathTree } from './curriculum';

/**
 * Collects everything we store about a user into a portable JSON-serialisable object.
 * Extend this whenever a new user-owned table is added (checked by test/export-coverage).
 */
export async function collectUserData(db: Executor, userId: string) {
  const [profile, preferences, goals, aiRequests, dataRequests] = await Promise.all([
    db.selectFrom('profiles').selectAll().where('user_id', '=', userId).executeTakeFirst(),
    db.selectFrom('learning_preferences').selectAll().where('user_id', '=', userId).executeTakeFirst(),
    db.selectFrom('learning_goals').selectAll().where('user_id', '=', userId).orderBy('created_at').execute(),
    db
      .selectFrom('ai_requests')
      .select(['feature', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'status', 'created_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
    db.selectFrom('data_requests').select(['kind', 'status', 'created_at', 'completed_at']).where('user_id', '=', userId).execute(),
  ]);
  const [pathIds, enrollments, jobs] = await Promise.all([
    db.selectFrom('learning_paths').select('id').where('owner_id', '=', userId).orderBy('created_at').execute(),
    db.selectFrom('enrollments').select(['path_id', 'status', 'started_at', 'target_date']).where('user_id', '=', userId).execute(),
    db
      .selectFrom('generation_jobs')
      .select(['kind', 'status', 'error_message', 'created_at', 'finished_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
  ]);
  const paths = [];
  for (const { id } of pathIds) {
    const tree = await getPathTree(db, id);
    if (tree) paths.push(tree);
  }
  return {
    format: 'lumen-export',
    version: 1,
    exported_at: new Date().toISOString(),
    profile: profile ?? null,
    preferences: preferences ?? null,
    learning_goals: goals,
    ai_usage: aiRequests,
    data_requests: dataRequests,
    learning_paths: paths,
    enrollments,
    generation_jobs: jobs,
  };
}

/** Tables holding user-owned rows that the export covers. */
export const EXPORTED_USER_TABLES = [
  'profiles',
  'learning_preferences',
  'learning_goals',
  'ai_requests',
  'data_requests',
  'learning_paths',
  'enrollments',
  'generation_jobs',
] as const;
/** User-keyed tables deliberately excluded from export, with the reason. */
export const NON_EXPORTED_USER_TABLES: Record<string, string> = {
  usage_quotas: 'derived billing counters',
  rate_limit_buckets: 'transient abuse-protection state',
  memberships: 'organization data, exported by the organization (Phase 6)',
};
