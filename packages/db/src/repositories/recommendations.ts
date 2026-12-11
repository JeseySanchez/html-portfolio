import type { Executor } from '../client';
import type { RecommendationsTable } from '../schema';

// The recommendation log (F14, D-031). Written by service code only (asSystem).

export type RecommendationRow = {
  userId: string;
  pathId: string;
  rank: number;
  actionKind: RecommendationsTable['action_kind'];
  targetId: string;
  score: number;
  features: Record<string, number>;
  reason: string;
  modelVersion: string;
};

/** The most recently logged batch for a path, in rank order. */
export async function latestBatch(db: Executor, userId: string, pathId: string) {
  const last = await db
    .selectFrom('recommendations')
    .select(['batch_id', 'created_at'])
    .where('user_id', '=', userId)
    .where('path_id', '=', pathId)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!last) return null;
  const rows = await db
    .selectFrom('recommendations')
    .select(['rank', 'action_kind', 'target_id'])
    .where('batch_id', '=', last.batch_id)
    .orderBy('rank')
    .execute();
  return { batchId: last.batch_id, createdAt: last.created_at, actions: rows };
}

/** Logs one ranked set shown together. */
export async function insertBatch(db: Executor, rows: RecommendationRow[]) {
  if (rows.length === 0) return null;
  const batchId = crypto.randomUUID();
  await db
    .insertInto('recommendations')
    .values(
      rows.map((r) => ({
        user_id: r.userId,
        path_id: r.pathId,
        batch_id: batchId,
        rank: r.rank,
        action_kind: r.actionKind,
        target_id: r.targetId,
        score: r.score,
        features: JSON.stringify(r.features),
        reason: r.reason,
        model_version: r.modelVersion,
      })),
    )
    .execute();
  return batchId;
}
