import type { ColumnType, Generated } from 'kysely';

/**
 * Kysely table types. Must mirror supabase/migrations. A drift test
 * (test/schema.db.test.ts) compares the column lists in TABLE_COLUMNS to the live database.
 */
type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type CreatedAt = ColumnType<Date, never, never>;
/** pg returns numeric as a string at runtime; callers wrap reads in Number(). */
type Numeric = ColumnType<number, number, number>;
type Json = ColumnType<unknown, string, string>;

export type AgeBand = 'adult' | 'teen' | 'child';
export type ExplanationStyle = 'simple' | 'balanced' | 'detailed' | 'socratic' | 'examples_first';
export type GoalStatus = 'active' | 'paused' | 'achieved' | 'archived';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface ProfilesTable {
  user_id: string;
  display_name: string | null;
  age_band: AgeBand | null;
  age_attested_at: Date | null;
  locale: Generated<string>;
  timezone: Generated<string>;
  onboarded_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export type ReadingFont = 'sans' | 'serif';
export type ReadingWidth = 'narrow' | 'standard' | 'wide';
export type ReadingSpacing = 'standard' | 'relaxed';

export interface LearningPreferencesTable {
  user_id: string;
  explanation_style: Generated<ExplanationStyle>;
  weekly_minutes_target: Generated<number>;
  session_length_min: Generated<number>;
  gamification_enabled: Generated<boolean>;
  reduced_motion: Generated<boolean>;
  font_scale: Generated<number>;
  theme: Generated<ThemePreference>;
  desired_retention: Generated<number>;
  dashboard_layout: ColumnType<Record<string, unknown>, string | undefined, string>;
  reading_font: Generated<ReadingFont>;
  reading_width: Generated<ReadingWidth>;
  reading_spacing: Generated<ReadingSpacing>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface SubjectsTable {
  id: Generated<string>;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  parent_id: string | null;
  position: Generated<number>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface LearningGoalsTable {
  id: Generated<string>;
  user_id: string;
  title: string;
  description: string | null;
  subject_id: string | null;
  current_level: Generated<number>;
  target_level: Generated<number>;
  deadline: ColumnType<string | null, string | null | undefined, string | null>;
  status: Generated<GoalStatus>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface OrganizationsTable {
  id: Generated<string>;
  name: string;
  kind: 'school' | 'company' | 'family' | 'community';
  created_at: CreatedAt;
}

export interface MembershipsTable {
  org_id: string;
  user_id: string;
  role: 'learner' | 'educator' | 'guardian' | 'group_admin' | 'org_admin';
  created_at: CreatedAt;
}

export interface AiRequestsTable {
  id: Generated<string>;
  user_id: string | null;
  feature: string;
  provider: string;
  model: string;
  prompt_id: string;
  prompt_version: number;
  input_tokens: Generated<number>;
  output_tokens: Generated<number>;
  cache_read_tokens: Generated<number>;
  cache_write_tokens: Generated<number>;
  cost_usd: Generated<number>;
  latency_ms: number | null;
  stop_reason: string | null;
  status: 'ok' | 'error' | 'refused' | 'truncated' | 'invalid_output';
  error_code: string | null;
  created_at: CreatedAt;
}

export interface UsageQuotasTable {
  user_id: string;
  period_start: ColumnType<string, string, string>;
  credits_used: Generated<number>;
  credits_limit: number;
  updated_at: Generated<Date>;
}

export interface RateLimitBucketsTable {
  user_id: string;
  action: string;
  tokens: number;
  refilled_at: Generated<Date>;
}

export interface DataRequestsTable {
  id: Generated<string>;
  user_id: string | null;
  kind: 'export' | 'deletion';
  status: Generated<'pending' | 'processing' | 'completed' | 'failed'>;
  error: string | null;
  created_at: CreatedAt;
  completed_at: Timestamp | null;
}

export interface AuditLogTable {
  id: Generated<string>;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  created_at: CreatedAt;
}

export interface ConceptsTable {
  id: Generated<string>;
  subject_id: string | null;
  slug: string;
  name: string;
  summary: string | null;
  difficulty: Generated<number>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export type ConceptEdgeKind = 'prerequisite' | 'related' | 'part_of' | 'applies_to';
export interface ConceptEdgesTable {
  from_concept_id: string;
  to_concept_id: string;
  kind: ConceptEdgeKind;
  weight: Generated<number>;
  created_at: CreatedAt;
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export interface GenerationJobsTable {
  id: Generated<string>;
  user_id: string | null;
  kind: string;
  status: Generated<JobStatus>;
  progress: Generated<number>;
  stage: string | null;
  payload: ColumnType<unknown, string | undefined, string>;
  result_ref: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  error_message: string | null;
  last_error: string | null;
  idempotency_key: string | null;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  run_at: Generated<Date>;
  locked_at: Date | null;
  locked_by: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
  finished_at: Date | null;
  target_id: string | null;
}

export type PathStatus = 'draft' | 'active' | 'archived';
export interface LearningPathsTable {
  id: Generated<string>;
  owner_id: string | null;
  subject_id: string | null;
  goal_id: string | null;
  title: string;
  description: string | null;
  level_from: Generated<number>;
  level_to: Generated<number>;
  estimated_minutes: Generated<number>;
  status: Generated<PathStatus>;
  origin: Generated<'template' | 'ai' | 'custom'>;
  generation_job_id: string | null;
  prompt_id: string | null;
  prompt_version: number | null;
  model: string | null;
  accepted_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
  /** Set when the path was made from a notebook's sources (R5). */
  notebook_id: string | null;
}

export interface PathPrerequisitesTable {
  path_id: string;
  concept_id: string;
}

export interface ModulesTable {
  id: Generated<string>;
  path_id: string;
  position: number;
  title: string;
  summary: string | null;
  milestone: Generated<boolean>;
  created_at: CreatedAt;
}

export type LessonKind = 'lesson' | 'exercise' | 'review';
export interface LessonsTable {
  id: Generated<string>;
  module_id: string;
  path_id: string;
  position: number;
  title: string;
  kind: Generated<LessonKind>;
  est_minutes: Generated<number>;
  created_at: CreatedAt;
  current_version_id: string | null;
}

export type LessonVersionStatus = 'generating' | 'ready' | 'failed';
export type LessonAdjustment = 'simpler' | 'deeper' | 'more_examples' | 'fresh';
export interface LessonVersionsTable {
  id: Generated<string>;
  lesson_id: string;
  path_id: string;
  version: number;
  status: Generated<LessonVersionStatus>;
  content_md: Generated<string>;
  adjustment: LessonAdjustment | null;
  generated_by: Generated<'ai' | 'human'>;
  prompt_id: string | null;
  prompt_version: number | null;
  model: string | null;
  generation_job_id: string | null;
  created_at: CreatedAt;
  completed_at: Date | null;
}

/** Passages of a notebook a lesson of a course from sources is written from (R5, D-040). */
export interface LessonPassagesTable {
  lesson_id: string;
  path_id: string;
  chunk_id: string;
  position: number;
}

/** Checked citations of a lesson version written from sources (R5). */
export interface LessonCitationsTable {
  id: Generated<string>;
  version_id: string;
  path_id: string;
  ordinal: number;
  source_id: string | null;
  chunk_id: string | null;
  source_title: string;
  page_start: number | null;
  page_end: number | null;
  char_start: number;
  char_end: number;
  quote: string;
}

export type LessonProgressStatus = 'in_progress' | 'completed';
export interface LessonProgressTable {
  user_id: string;
  lesson_id: string;
  path_id: string;
  status: Generated<LessonProgressStatus>;
  last_position: ColumnType<number, number | undefined, number>;
  time_spent_sec: Generated<number>;
  started_at: CreatedAt;
  completed_at: Date | null;
  updated_at: Generated<Date>;
}

export type TutorModeValue = 'explain_simply' | 'socratic' | 'step_by_step' | 'real_world';
export interface ConversationsTable {
  id: Generated<string>;
  user_id: string;
  kind: Generated<'tutor'>;
  context_type: Generated<'lesson'>;
  lesson_id: string;
  path_id: string;
  title: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export type MessageRole = 'user' | 'assistant';
export type MessageStatus = 'streaming' | 'complete' | 'stopped' | 'failed';
export interface MessagesTable {
  id: Generated<string>;
  conversation_id: string;
  user_id: string;
  role: MessageRole;
  content: Generated<string>;
  mode: TutorModeValue;
  quote: string | null;
  status: Generated<MessageStatus>;
  model: string | null;
  prompt_id: string | null;
  prompt_version: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  feedback: -1 | 1 | null;
  created_at: CreatedAt;
}

/** The source passage a notebook card or question was written from (R4b, D-038). */
export interface PassageColumns {
  source_id: string | null;
  chunk_id: string | null;
  source_title: string | null;
  page_start: number | null;
  page_end: number | null;
  char_start: number | null;
  char_end: number | null;
  quote: string | null;
}

export type AssessmentKind = 'lesson_quiz' | 'module_test' | 'source_quiz';
export interface AssessmentsTable {
  id: Generated<string>;
  owner_id: string;
  /** Course quizzes: their path and module. Null on a source quiz. */
  path_id: string | null;
  module_id: string | null;
  /** Source quizzes (R4b): the notebook. */
  notebook_id: string | null;
  lesson_id: string | null;
  kind: AssessmentKind;
  title: string;
  question_count: number;
  generated_by: Generated<'ai' | 'human'>;
  generation_job_id: string | null;
  prompt_id: string | null;
  prompt_version: number | null;
  model: string | null;
  created_at: CreatedAt;
}

export type QuestionType = 'mcq' | 'true_false' | 'fill_blank' | 'short_answer';
export interface QuestionsTable extends PassageColumns {
  id: Generated<string>;
  assessment_id: string;
  position: number;
  type: QuestionType;
  prompt: Json;
  answer_key: Json;
  explanation: string;
  difficulty: Generated<number>;
}

export interface QuestionConceptsTable {
  question_id: string;
  concept_id: string;
}

export type AttemptStatus = 'in_progress' | 'completed';
export interface AssessmentAttemptsTable {
  id: Generated<string>;
  user_id: string;
  assessment_id: string;
  status: Generated<AttemptStatus>;
  score: ColumnType<number | null, number | null | undefined, number | null>;
  correct_count: number | null;
  started_at: Generated<Date>;
  completed_at: Date | null;
}

export interface ResponsesTable {
  id: Generated<string>;
  attempt_id: string;
  question_id: string;
  user_id: string;
  answer: Json;
  is_correct: boolean;
  score: ColumnType<number, number, number>;
  grader: 'auto' | 'ai';
  feedback: string | null;
  rubric_results: ColumnType<unknown, string | null | undefined, string | null>;
  model: string | null;
  latency_ms: number | null;
  created_at: CreatedAt;
}

export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create';
export interface LearningObjectivesTable {
  id: Generated<string>;
  lesson_id: string;
  path_id: string;
  position: number;
  statement: string;
  bloom_level: BloomLevel;
}

export interface ObjectiveConceptsTable {
  objective_id: string;
  concept_id: string;
}

export type EnrollmentStatus = 'active' | 'paused' | 'completed' | 'dropped';
export interface EnrollmentsTable {
  id: Generated<string>;
  user_id: string;
  path_id: string;
  status: Generated<EnrollmentStatus>;
  started_at: Generated<Date>;
  target_date: ColumnType<string | null, string | null | undefined, string | null>;
  updated_at: Generated<Date>;
}

export interface AuthUsersTable {
  id: string;
  email: string | null;
  created_at: CreatedAt;
}

export interface Database {
  profiles: ProfilesTable;
  learning_preferences: LearningPreferencesTable;
  subjects: SubjectsTable;
  learning_goals: LearningGoalsTable;
  organizations: OrganizationsTable;
  memberships: MembershipsTable;
  ai_requests: AiRequestsTable;
  usage_quotas: UsageQuotasTable;
  rate_limit_buckets: RateLimitBucketsTable;
  data_requests: DataRequestsTable;
  audit_log: AuditLogTable;
  concepts: ConceptsTable;
  concept_edges: ConceptEdgesTable;
  generation_jobs: GenerationJobsTable;
  learning_paths: LearningPathsTable;
  path_prerequisites: PathPrerequisitesTable;
  modules: ModulesTable;
  lessons: LessonsTable;
  learning_objectives: LearningObjectivesTable;
  objective_concepts: ObjectiveConceptsTable;
  enrollments: EnrollmentsTable;
  lesson_versions: LessonVersionsTable;
  lesson_passages: LessonPassagesTable;
  lesson_citations: LessonCitationsTable;
  lesson_progress: LessonProgressTable;
  conversations: ConversationsTable;
  messages: MessagesTable;
  assessments: AssessmentsTable;
  questions: QuestionsTable;
  question_concepts: QuestionConceptsTable;
  assessment_attempts: AssessmentAttemptsTable;
  responses: ResponsesTable;
  notes: NotesTable;
  mastery_evidence: MasteryEvidenceTable;
  learner_concept_states: LearnerConceptStatesTable;
  bookmarks: BookmarksTable;
  flashcards: FlashcardsTable;
  flashcard_concepts: FlashcardConceptsTable;
  card_schedules: CardSchedulesTable;
  card_reviews: CardReviewsTable;
  recommendations: RecommendationsTable;
  study_days: StudyDaysTable;
  notebooks: NotebooksTable;
  sources: SourcesTable;
  source_texts: SourceTextsTable;
  document_chunks: DocumentChunksTable;
  research_messages: ResearchMessagesTable;
  research_citations: ResearchCitationsTable;
  study_materials: StudyMaterialsTable;
  study_material_citations: StudyMaterialCitationsTable;
  'auth.users': AuthUsersTable;
}

export interface NotesTable {
  id: Generated<string>;
  user_id: string;
  lesson_id: string;
  path_id: string;
  body: string;
  quote: string | null;
  section_id: string | null;
  section_title: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface BookmarksTable {
  id: Generated<string>;
  user_id: string;
  lesson_id: string;
  path_id: string;
  section_id: string | null;
  section_title: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export type EvidenceTypeValue = 'retrieval' | 'assessment' | 'application' | 'explanation' | 'transfer' | 'tutor_signal';
export interface MasteryEvidenceTable {
  id: Generated<string>;
  user_id: string;
  concept_id: string;
  evidence_type: EvidenceTypeValue;
  outcome: Numeric;
  weight: Numeric;
  source_type: 'response' | 'card_review';
  source_id: string;
  path_id: string | null;
  occurred_at: Date;
  created_at: CreatedAt;
}

export interface LearnerConceptStatesTable {
  user_id: string;
  concept_id: string;
  mastery: Numeric;
  confidence: Numeric;
  state: 'practicing' | 'proficient' | 'mastered';
  evidence_count: number;
  evidence_types: number;
  first_evidence_at: Date;
  last_evidence_at: Date;
  explain: Json;
  updated_at: Generated<Date>;
}

export interface FlashcardsTable extends PassageColumns {
  id: Generated<string>;
  user_id: string;
  /** A lesson card: its lesson and path. Null on a notebook card. */
  lesson_id: string | null;
  path_id: string | null;
  /** A notebook card (R4b): the notebook its sources belong to. */
  notebook_id: string | null;
  type: 'basic' | 'cloze';
  front: string;
  back: Generated<string>;
  origin: Generated<'ai' | 'manual'>;
  generation_job_id: string | null;
  suspended: Generated<boolean>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface FlashcardConceptsTable {
  card_id: string;
  concept_id: string;
}

export interface CardSchedulesTable {
  card_id: string;
  user_id: string;
  state: number;
  due_at: Date;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  last_review_at: Date | null;
  version: number;
  updated_at: Timestamp;
}

export interface CardReviewsTable {
  id: Generated<string>;
  user_id: string;
  card_id: string;
  /** Null for a notebook card. */
  path_id: string | null;
  rating: number;
  state_before: number;
  due_before: Date;
  stability_after: number;
  difficulty_after: number;
  elapsed_days: number;
  scheduled_days: number;
  duration_ms: number | null;
  reviewed_at: Generated<Date>;
}

export type { Json };

export interface RecommendationsTable {
  id: Generated<string>;
  user_id: string;
  path_id: string;
  batch_id: string;
  rank: number;
  action_kind: 'continue_lesson' | 'review_cards' | 'remediate_concept' | 'revisit_prerequisite' | 'take_module_test';
  target_id: string;
  score: Numeric;
  features: Json;
  reason: string;
  model_version: string;
  created_at: Generated<Date>;
}

export interface StudyDaysTable {
  user_id: string;
  /** YYYY-MM-DD in the learner's time zone. */
  day: ColumnType<string, string, string>;
  reading_seconds: Generated<number>;
  review_seconds: Generated<number>;
  assessment_seconds: Generated<number>;
  reviews: Generated<number>;
  answers: Generated<number>;
  lessons_completed: Generated<number>;
  updated_at: Generated<Date>;
}

export interface NotebooksTable {
  id: Generated<string>;
  user_id: string;
  title: string;
  description: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type SourceKind = 'pdf' | 'docx' | 'txt' | 'md' | 'text';
export type SourceStatus = 'uploading' | 'pending' | 'processing' | 'ready' | 'failed';

export interface SourcesTable {
  id: Generated<string>;
  notebook_id: string;
  user_id: string;
  kind: SourceKind;
  title: string;
  file_name: string | null;
  storage_path: string;
  bytes: number;
  sha256: string | null;
  status: Generated<SourceStatus>;
  error: string | null;
  meta: ColumnType<unknown, string | undefined, string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  ready_at: Timestamp | null;
}

export interface SourceTextsTable {
  source_id: string;
  user_id: string;
  text: string;
  parts: Json;
  outline: Json;
}

export interface DocumentChunksTable {
  id: Generated<string>;
  source_id: string;
  user_id: string;
  ordinal: number;
  text: string;
  token_count: number;
  page_start: number | null;
  page_end: number | null;
  heading_path: ColumnType<string[], string[] | undefined, string[]>;
  char_start: number;
  char_end: number;
  notebook_id: string;
  /** Generated by Postgres; never written. */
  tsv: ColumnType<string, never, never>;
  /** pgvector literal ('[0.1,0.2,…]') on write; string on read (select it only to test). */
  embedding: ColumnType<string | null, string | null | undefined, string | null>;
  embedding_model: string | null;
}

export type ResearchModeValue = 'ask' | 'summarise' | 'compare' | 'contradictions' | 'concepts';
export interface ResearchMessagesTable {
  id: Generated<string>;
  notebook_id: string;
  user_id: string;
  role: MessageRole;
  content: Generated<string>;
  mode: ResearchModeValue;
  status: Generated<MessageStatus>;
  passage_count: number | null;
  dropped_citations: number | null;
  model: string | null;
  prompt_id: string | null;
  prompt_version: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  feedback: -1 | 1 | null;
  created_at: CreatedAt;
}

export interface ResearchCitationsTable {
  id: Generated<string>;
  message_id: string;
  user_id: string;
  ordinal: number;
  source_id: string | null;
  chunk_id: string | null;
  source_title: string;
  page_start: number | null;
  page_end: number | null;
  char_start: number;
  char_end: number;
  quote: string;
}

export type StudyMaterialKind = 'summary' | 'study_guide' | 'glossary' | 'outline' | 'comparison' | 'revision_sheet' | 'discussion' | 'mind_map';
export interface StudyMaterialsTable {
  id: Generated<string>;
  notebook_id: string;
  user_id: string;
  kind: StudyMaterialKind;
  title: string;
  focus: string | null;
  status: Generated<'pending' | 'ready'>;
  content: Generated<string>;
  source_ids: string[];
  input_chars: number | null;
  dropped_citations: number | null;
  edited: Generated<boolean>;
  model: string | null;
  prompt_id: string | null;
  prompt_version: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface StudyMaterialCitationsTable {
  id: Generated<string>;
  material_id: string;
  user_id: string;
  ordinal: number;
  source_id: string | null;
  chunk_id: string | null;
  source_title: string;
  page_start: number | null;
  page_end: number | null;
  char_start: number;
  char_end: number;
  quote: string;
}
