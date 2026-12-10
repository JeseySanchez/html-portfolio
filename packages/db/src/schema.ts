import type { ColumnType, Generated } from 'kysely';

/**
 * Kysely table types. Must mirror supabase/migrations. A drift test
 * (test/schema-drift.db.test.ts) compares these column lists to the live database.
 */
type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type CreatedAt = ColumnType<Date, never, never>;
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
  'auth.users': AuthUsersTable;
}

export type { Json };
