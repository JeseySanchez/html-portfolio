/**
 * Usage protection policy (PRD M15). Numbers are conservative defaults pending pricing (Q8).
 * Rate limits stop bursts; the monthly budget caps a single user's AI cost.
 */
export type RateLimitedAction = 'ai_goal_refinement' | 'ai_curriculum' | 'ai_lesson' | 'ai_generation' | 'ai_tutor' | 'ai_assessment' | 'ai_grading' | 'ai_flashcards' | 'source_ingest' | 'research_search' | 'research_answer' | 'study_material' | 'source_practice' | 'data_export';

export const RATE_LIMITS: Record<RateLimitedAction, { capacity: number; refillPerSecond: number }> = {
  ai_goal_refinement: { capacity: 10, refillPerSecond: 10 / 3600 }, // 10 per hour
  ai_curriculum: { capacity: 3, refillPerSecond: 5 / 86400 }, // bursts of 3, then 5 per day
  ai_lesson: { capacity: 8, refillPerSecond: 30 / 86400 }, // bursts of 8, then 30 per day (first opens and rewrites)
  ai_generation: { capacity: 20, refillPerSecond: 20 / 3600 },
  ai_tutor: { capacity: 30, refillPerSecond: 60 / 3600 },
  ai_assessment: { capacity: 6, refillPerSecond: 20 / 86400 }, // bursts of 6, then 20 question sets per day
  ai_grading: { capacity: 30, refillPerSecond: 120 / 3600 }, // short answers graded by AI
  ai_flashcards: { capacity: 6, refillPerSecond: 20 / 86400 }, // bursts of 6, then 20 card sets per day
  source_ingest: { capacity: 30, refillPerSecond: 100 / 86400 }, // bursts of 30, then 100 sources per day
  research_search: { capacity: 30, refillPerSecond: 600 / 3600 }, // bursts of 30, then 10 searches a minute
  research_answer: { capacity: 20, refillPerSecond: 60 / 3600 }, // bursts of 20, then 60 questions an hour
  study_material: { capacity: 6, refillPerSecond: 20 / 86400 }, // bursts of 6, then 20 a day (each reads whole sources)
  source_practice: { capacity: 6, refillPerSecond: 20 / 86400 }, // card sets and quizzes from sources: bursts of 6, then 20 a day
  data_export: { capacity: 3, refillPerSecond: 3 / 86400 }, // 3 per day
};

/** Monthly AI spend budget per learner in USD (provider cost, not price). */
export const DEFAULT_MONTHLY_AI_BUDGET_USD = 5;

/** First day of the UTC month containing `now`, as YYYY-MM-DD. */
export function quotaPeriodStart(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function isOverBudget(used: number, limit: number): boolean {
  return used >= limit;
}
