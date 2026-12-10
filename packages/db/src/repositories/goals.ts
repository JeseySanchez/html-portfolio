import type { Executor } from '../client';
import type { GoalStatus } from '../schema';

export interface GoalInput {
  title: string;
  description?: string | null;
  subject_id?: string | null;
  current_level: number;
  target_level: number;
  deadline?: string | null;
}

export async function listGoals(db: Executor, userId: string, statuses: GoalStatus[] = ['active', 'paused']) {
  return db
    .selectFrom('learning_goals as g')
    .leftJoin('subjects as s', 's.id', 'g.subject_id')
    .select([
      'g.id', 'g.title', 'g.description', 'g.subject_id', 'g.current_level', 'g.target_level',
      'g.deadline', 'g.status', 'g.created_at', 's.name as subject_name', 's.icon as subject_icon',
    ])
    .where('g.user_id', '=', userId)
    .where('g.status', 'in', statuses)
    .orderBy('g.created_at', 'asc')
    .execute();
}

export async function createGoal(db: Executor, userId: string, input: GoalInput) {
  return db
    .insertInto('learning_goals')
    .values({ user_id: userId, ...input })
    .returningAll()
    .executeTakeFirstOrThrow();
}

export async function updateGoal(db: Executor, userId: string, goalId: string, patch: Partial<GoalInput> & { status?: GoalStatus }) {
  return db
    .updateTable('learning_goals')
    .set(patch)
    .where('id', '=', goalId)
    .where('user_id', '=', userId)
    .returningAll()
    .executeTakeFirst();
}

export async function deleteGoal(db: Executor, userId: string, goalId: string) {
  const result = await db.deleteFrom('learning_goals').where('id', '=', goalId).where('user_id', '=', userId).executeTakeFirst();
  return Number(result.numDeletedRows) > 0;
}
