import type { TextFeature, Effort } from './types';

export interface FeatureRoute {
  model: string;
  effort: Effort;
  maxTokens: number;
}

/**
 * Per-feature model routing (docs/AI_SYSTEM.md §1.1, decision D-011). Every feature uses
 * claude-opus-5-5 until evals justify a change. Changing a model is a config edit, not a code change.
 */
export const FEATURE_ROUTES: Record<TextFeature, FeatureRoute> = {
  goal_refinement: { model: 'claude-opus-5-5', effort: 'low', maxTokens: 4_000 },
  curriculum_generation: { model: 'claude-opus-5-5', effort: 'high', maxTokens: 32_000 },
  lesson_generation: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 16_000 },
  tutor_chat: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 8_000 },
  assessment_generation: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 16_000 },
  short_answer_grading: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 4_000 },
  flashcard_generation: { model: 'claude-opus-5-5', effort: 'low', maxTokens: 8_000 },
  tutor_signal_classifier: { model: 'claude-opus-5-5', effort: 'low', maxTokens: 2_000 },
  research_answer: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 8_000 },
  study_material: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 16_000 },
  source_flashcards: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 12_000 },
  source_quiz: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 16_000 },
  notebook_course: { model: 'claude-opus-5-5', effort: 'high', maxTokens: 32_000 },
  source_lesson: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 16_000 },
};
