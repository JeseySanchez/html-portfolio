-- Phase 1 foundation: identity, preferences, goals, subject catalogue, organizations,
-- AI/usage operations tables, data requests, audit log.
-- Conventions: docs/DATABASE_SCHEMA.md. Every user-data table has RLS enabled.
-- Grants are explicit (we do not rely on Supabase's default "grant all" privileges).

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Lock the public schema down; grant table by table below.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Identity & profile
-- ---------------------------------------------------------------------------
create type public.age_band as enum ('adult', 'teen', 'child');
create type public.explanation_style as enum ('simple', 'balanced', 'detailed', 'socratic', 'examples_first');
create type public.goal_status as enum ('active', 'paused', 'achieved', 'archived');

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  age_band public.age_band,
  age_attested_at timestamptz,
  locale text not null default 'en' check (char_length(locale) between 2 and 16),
  timezone text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- An onboarded account must have attested its age band (adults only in the MVP: D-012).
  constraint onboarded_requires_age check (onboarded_at is null or (age_band is not null and age_attested_at is not null))
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.learning_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  explanation_style public.explanation_style not null default 'balanced',
  weekly_minutes_target integer not null default 180 check (weekly_minutes_target between 15 and 3000),
  session_length_min integer not null default 25 check (session_length_min between 5 and 240),
  gamification_enabled boolean not null default true,
  reduced_motion boolean not null default false,
  font_scale numeric(3, 2) not null default 1.00 check (font_scale between 0.85 and 1.50),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  desired_retention numeric(3, 2) not null default 0.90 check (desired_retention between 0.70 and 0.97),
  dashboard_layout jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger learning_preferences_updated_at before update on public.learning_preferences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Subject catalogue (shared, read-only to users)
-- ---------------------------------------------------------------------------
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 120),
  description text,
  icon text,
  parent_id uuid references public.subjects (id) on delete restrict,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index subjects_parent_idx on public.subjects (parent_id);
create trigger subjects_updated_at before update on public.subjects
  for each row execute function public.set_updated_at();

create table public.learning_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 200),
  description text check (description is null or char_length(description) <= 2000),
  subject_id uuid references public.subjects (id) on delete set null,
  current_level smallint not null default 0 check (current_level between 0 and 5),
  target_level smallint not null default 3 check (target_level between 0 and 5),
  deadline date,
  status public.goal_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint target_not_below_current check (target_level >= current_level)
);
create index learning_goals_user_idx on public.learning_goals (user_id, status);
create trigger learning_goals_updated_at before update on public.learning_goals
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Organizations (used from Phase 6; present now so RLS can extend without rewrites)
-- ---------------------------------------------------------------------------
create type public.member_role as enum ('learner', 'educator', 'guardian', 'group_admin', 'org_admin');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  kind text not null check (kind in ('school', 'company', 'family', 'community')),
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index memberships_user_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- AI operations: request ledger, quotas, rate limits
-- ---------------------------------------------------------------------------
create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  feature text not null,
  provider text not null,
  model text not null,
  prompt_id text not null,
  prompt_version integer not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  latency_ms integer,
  stop_reason text,
  status text not null check (status in ('ok', 'error', 'refused', 'truncated', 'invalid_output')),
  error_code text,
  created_at timestamptz not null default now()
);
create index ai_requests_user_idx on public.ai_requests (user_id, created_at desc);

create table public.usage_quotas (
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null,
  credits_used numeric(14, 6) not null default 0 check (credits_used >= 0),
  credits_limit numeric(14, 6) not null check (credits_limit >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);

create table public.rate_limit_buckets (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  tokens double precision not null,
  refilled_at timestamptz not null default now(),
  primary key (user_id, action)
);

-- Atomic token-bucket consumption. Returns true when the action is allowed.
create or replace function public.consume_rate_limit(
  p_user_id uuid, p_action text, p_capacity double precision, p_refill_per_second double precision, p_cost double precision default 1
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_tokens double precision;
begin
  if p_capacity <= 0 or p_refill_per_second < 0 or p_cost <= 0 then
    raise exception 'invalid rate limit parameters';
  end if;

  insert into public.rate_limit_buckets as b (user_id, action, tokens, refilled_at)
  values (p_user_id, p_action, p_capacity, now())
  on conflict (user_id, action) do update
    set tokens = least(p_capacity, b.tokens + extract(epoch from (now() - b.refilled_at)) * p_refill_per_second),
        refilled_at = now()
  returning tokens into v_tokens;

  if v_tokens >= p_cost then
    update public.rate_limit_buckets set tokens = v_tokens - p_cost
    where user_id = p_user_id and action = p_action;
    return true;
  end if;
  return false;
end $$;
revoke all on function public.consume_rate_limit(uuid, text, double precision, double precision, double precision) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Privacy: data export / deletion requests; audit log
-- ---------------------------------------------------------------------------
create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('export', 'deletion')),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index data_requests_user_idx on public.data_requests (user_id, created_at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  target_type text,
  target_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_actor_idx on public.audit_log (actor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- New-user bootstrap: profile + default preferences
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  insert into public.learning_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.learning_preferences enable row level security;
alter table public.learning_goals enable row level security;
alter table public.subjects enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.ai_requests enable row level security;
alter table public.usage_quotas enable row level security;
alter table public.rate_limit_buckets enable row level security;
alter table public.data_requests enable row level security;
alter table public.audit_log enable row level security;

-- profiles / preferences: a user reads and updates only their own row. Rows are created by trigger.
create policy profiles_select_own on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, update (display_name, locale, timezone, age_band, age_attested_at, onboarded_at) on public.profiles to authenticated;

create policy prefs_select_own on public.learning_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy prefs_update_own on public.learning_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, update (explanation_style, weekly_minutes_target, session_length_min, gamification_enabled,
  reduced_motion, font_scale, theme, desired_retention, dashboard_layout) on public.learning_preferences to authenticated;

-- goals: full CRUD on own rows.
create policy goals_all_own on public.learning_goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.learning_goals to authenticated;

-- subjects: catalogue readable by signed-in users; writes only via service role / migrations.
create policy subjects_read on public.subjects for select to authenticated using (true);
grant select on public.subjects to authenticated;

-- organizations / memberships: members can see their own memberships and orgs (P6 extends this).
create policy memberships_select_own on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));
create policy organizations_select_member on public.organizations for select to authenticated
  using (exists (select 1 from public.memberships m where m.org_id = organizations.id and m.user_id = (select auth.uid())));
grant select on public.memberships, public.organizations to authenticated;

-- Service-written tables: users may read their own rows; no client writes (D-013 pattern).
create policy ai_requests_select_own on public.ai_requests for select to authenticated
  using (user_id = (select auth.uid()));
create policy usage_quotas_select_own on public.usage_quotas for select to authenticated
  using (user_id = (select auth.uid()));
create policy data_requests_select_own on public.data_requests for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.ai_requests, public.usage_quotas, public.data_requests to authenticated;
-- rate_limit_buckets and audit_log: no access for anon/authenticated at all (RLS on, no policies, no grants).

grant usage on schema public to anon, authenticated;
