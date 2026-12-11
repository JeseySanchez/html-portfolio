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
  const ownedPathIds = pathIds.map((p) => p.id);
  const [conversations, messages] = await Promise.all([
    db.selectFrom('conversations').select(['id', 'kind', 'context_type', 'lesson_id', 'path_id', 'title', 'created_at']).where('user_id', '=', userId).orderBy('created_at').execute(),
    db
      .selectFrom('messages')
      .select(['conversation_id', 'role', 'content', 'mode', 'quote', 'status', 'model', 'feedback', 'created_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
  ]);
  const [evidence, conceptStates] = await Promise.all([
    db
      .selectFrom('mastery_evidence')
      .innerJoin('concepts', 'concepts.id', 'mastery_evidence.concept_id')
      .select(['mastery_evidence.concept_id', 'concepts.name as concept_name', 'evidence_type', 'outcome', 'weight', 'source_type', 'source_id', 'path_id', 'occurred_at'])
      .where('mastery_evidence.user_id', '=', userId)
      .orderBy('occurred_at')
      .execute(),
    db
      .selectFrom('learner_concept_states')
      .innerJoin('concepts', 'concepts.id', 'learner_concept_states.concept_id')
      .select(['learner_concept_states.concept_id', 'concepts.name as concept_name', 'mastery', 'confidence', 'state', 'evidence_count', 'first_evidence_at', 'last_evidence_at', 'explain'])
      .where('learner_concept_states.user_id', '=', userId)
      .execute(),
  ]);
  const [notes, bookmarks] = await Promise.all([
    db.selectFrom('notes').select(['id', 'lesson_id', 'path_id', 'body', 'quote', 'section_id', 'section_title', 'created_at', 'updated_at']).where('user_id', '=', userId).orderBy('created_at').execute(),
    db.selectFrom('bookmarks').select(['id', 'lesson_id', 'path_id', 'section_id', 'section_title', 'created_at', 'updated_at']).where('user_id', '=', userId).orderBy('created_at').execute(),
  ]);
  const [cards, schedules, reviews] = await Promise.all([
    db.selectFrom('flashcards').select(['id', 'lesson_id', 'path_id', 'notebook_id', 'type', 'front', 'back', 'origin', 'suspended', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote', 'created_at', 'updated_at']).where('user_id', '=', userId).orderBy('created_at').execute(),
    db
      .selectFrom('card_schedules')
      .select(['card_id', 'state', 'due_at', 'stability', 'difficulty', 'reps', 'lapses', 'last_review_at'])
      .where('user_id', '=', userId)
      .execute(),
    db
      .selectFrom('card_reviews')
      .select(['card_id', 'rating', 'state_before', 'due_before', 'stability_after', 'difficulty_after', 'elapsed_days', 'scheduled_days', 'duration_ms', 'reviewed_at'])
      .where('user_id', '=', userId)
      .orderBy('reviewed_at')
      .execute(),
  ]);
  const recommendations = await db
    .selectFrom('recommendations')
    .select(['path_id', 'batch_id', 'rank', 'action_kind', 'target_id', 'score', 'features', 'reason', 'model_version', 'created_at'])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('rank')
    .execute();
  const studyDays = await db
    .selectFrom('study_days')
    .select(['day', 'reading_seconds', 'review_seconds', 'assessment_seconds', 'reviews', 'answers', 'lessons_completed'])
    .where('user_id', '=', userId)
    .orderBy('day')
    .execute();
  const [researchMessages, researchCitations] = await Promise.all([
    db
      .selectFrom('research_messages')
      .select(['id', 'notebook_id', 'role', 'content', 'mode', 'status', 'feedback', 'model', 'created_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
    db
      .selectFrom('research_citations')
      .select(['message_id', 'ordinal', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
      .where('user_id', '=', userId)
      .orderBy('ordinal')
      .execute(),
  ]);
  const [materials, materialCitations] = await Promise.all([
    db
      .selectFrom('study_materials')
      .select(['id', 'notebook_id', 'kind', 'title', 'focus', 'status', 'content', 'source_ids', 'edited', 'model', 'created_at', 'updated_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
    db
      .selectFrom('study_material_citations')
      .select(['material_id', 'ordinal', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
      .where('user_id', '=', userId)
      .orderBy('ordinal')
      .execute(),
  ]);
  const [notebooks, sources, sourceTexts, chunks] = await Promise.all([
    db.selectFrom('notebooks').select(['id', 'title', 'description', 'created_at', 'updated_at']).where('user_id', '=', userId).orderBy('created_at').execute(),
    db
      .selectFrom('sources')
      .select(['id', 'notebook_id', 'kind', 'title', 'file_name', 'bytes', 'sha256', 'status', 'error', 'meta', 'created_at', 'ready_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
    db.selectFrom('source_texts').select(['source_id', 'text', 'outline']).where('user_id', '=', userId).execute(),
    // Chunk text is a slice of the source text, so only the offsets are exported.
    db
      .selectFrom('document_chunks')
      .select(['source_id', 'ordinal', 'page_start', 'page_end', 'heading_path', 'char_start', 'char_end'])
      .where('user_id', '=', userId)
      .orderBy('source_id')
      .orderBy('ordinal')
      .execute(),
  ]);
  const [assessments, attempts, responses] = await Promise.all([
    db.selectFrom('assessments').select(['id', 'path_id', 'module_id', 'lesson_id', 'notebook_id', 'kind', 'title', 'model', 'created_at']).where('owner_id', '=', userId).orderBy('created_at').execute(),
    db.selectFrom('assessment_attempts').select(['id', 'assessment_id', 'status', 'score', 'correct_count', 'started_at', 'completed_at']).where('user_id', '=', userId).execute(),
    db
      .selectFrom('responses')
      .select(['attempt_id', 'question_id', 'answer', 'is_correct', 'score', 'grader', 'feedback', 'created_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute(),
  ]);
  const questions =
    assessments.length === 0
      ? []
      : await db
          .selectFrom('questions')
          .select(['id', 'assessment_id', 'position', 'type', 'prompt', 'answer_key', 'explanation', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
          .where(
            'assessment_id',
            'in',
            assessments.map((a) => a.id),
          )
          .orderBy('assessment_id')
          .orderBy('position')
          .execute();
  const [lessonProgress, lessonVersions] = await Promise.all([
    db
      .selectFrom('lesson_progress')
      .select(['lesson_id', 'path_id', 'status', 'last_position', 'time_spent_sec', 'started_at', 'completed_at'])
      .where('user_id', '=', userId)
      .execute(),
    ownedPathIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('lesson_versions')
          .select(['id', 'lesson_id', 'version', 'status', 'adjustment', 'content_md', 'model', 'created_at'])
          .where('path_id', 'in', ownedPathIds)
          .where('status', '=', 'ready')
          .orderBy('lesson_id')
          .orderBy('version')
          .execute(),
  ]);
  const [lessonCitations, lessonPassages] =
    ownedPathIds.length === 0
      ? [[], []]
      : await Promise.all([
          db
            .selectFrom('lesson_citations')
            .select(['version_id', 'ordinal', 'source_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'])
            .where('path_id', 'in', ownedPathIds)
            .orderBy('version_id')
            .orderBy('ordinal')
            .execute(),
          db.selectFrom('lesson_passages').select(['lesson_id', 'chunk_id', 'position']).where('path_id', 'in', ownedPathIds).orderBy('lesson_id').orderBy('position').execute(),
        ]);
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
    lesson_progress: lessonProgress,
    lesson_versions: lessonVersions.map(({ id, ...v }) => ({ ...v, citations: lessonCitations.filter((c) => c.version_id === id).map(({ version_id: _version, ...c }) => c) })),
    lesson_passages: lessonPassages,
    assessments: assessments.map((a) => ({
      ...a,
      questions: questions.filter((q) => q.assessment_id === a.id),
      attempts: attempts.filter((t) => t.assessment_id === a.id).map((t) => ({ ...t, responses: responses.filter((r) => r.attempt_id === t.id) })),
    })),
    notes,
    bookmarks,
    study_days: studyDays,
    notebooks: notebooks.map((n) => ({
      ...n,
      // Original files are not included; each can be downloaded from its source page.
      sources: sources
        .filter((src) => src.notebook_id === n.id)
        .map((src) => ({
          ...src,
          text: sourceTexts.find((t) => t.source_id === src.id)?.text ?? null,
          outline: sourceTexts.find((t) => t.source_id === src.id)?.outline ?? null,
          chunks: chunks.filter((c) => c.source_id === src.id),
        })),
      conversation: researchMessages
        .filter((m) => m.notebook_id === n.id)
        .map(({ notebook_id: _notebook, ...m }) => ({ ...m, citations: researchCitations.filter((c) => c.message_id === m.id).map(({ message_id: _message, ...c }) => c) })),
      study_materials: materials
        .filter((m) => m.notebook_id === n.id)
        .map(({ notebook_id: _notebook, ...m }) => ({ ...m, citations: materialCitations.filter((c) => c.material_id === m.id).map(({ material_id: _material, ...c }) => c) })),
    })),
    learner_model: { concepts: conceptStates, evidence, recommendations },
    flashcards: cards.map((c) => ({ ...c, schedule: schedules.find((s) => s.card_id === c.id) ?? null, reviews: reviews.filter((r) => r.card_id === c.id) })),
    tutor_conversations: conversations.map((c) => ({ ...c, messages: messages.filter((m) => m.conversation_id === c.id) })),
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
  'lesson_progress',
  'conversations',
  'messages',
  'assessments',
  'assessment_attempts',
  'responses',
  'notes',
  'bookmarks',
  'mastery_evidence',
  'learner_concept_states',
  'flashcards',
  'card_schedules',
  'card_reviews',
  'recommendations',
  'study_days',
  'notebooks',
  'sources',
  'source_texts',
  'document_chunks',
  'research_messages',
  'research_citations',
  'study_materials',
  'study_material_citations',
] as const;
/** User-keyed tables deliberately excluded from export, with the reason. */
export const NON_EXPORTED_USER_TABLES: Record<string, string> = {
  usage_quotas: 'derived billing counters',
  rate_limit_buckets: 'transient abuse-protection state',
  memberships: 'organization data, exported by the organization (Phase 6)',
};
