-- Phase 2b / F15: study time per day, for Home's week and streak.
-- See docs/DATABASE_SCHEMA.md §4 and docs/DECISIONS.md D-032.
--
-- One row per learner and calendar day in the learner's time zone, added to by service code when
-- they read, review cards, answer questions and finish lessons. Written only by the server
-- (asSystem); learners read their own rows. No backfill: activity before F15 isn't counted.

create table public.study_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  reading_seconds integer not null default 0 check (reading_seconds between 0 and 86400),
  review_seconds integer not null default 0 check (review_seconds between 0 and 86400),
  assessment_seconds integer not null default 0 check (assessment_seconds between 0 and 86400),
  reviews integer not null default 0 check (reviews >= 0),
  answers integer not null default 0 check (answers >= 0),
  lessons_completed integer not null default 0 check (lessons_completed >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.study_days enable row level security;

create policy study_days_select_own on public.study_days for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.study_days to authenticated;
