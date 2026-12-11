-- Phase 2b / F14: the recommendation log behind "Your next move".
-- See docs/DATABASE_SCHEMA.md §4, docs/AI_SYSTEM.md §6.4 and docs/DECISIONS.md D-031.
--
-- Recommendations are computed on read from the learner model; this table only records what was
-- shown, with the features it was scored on, so the weights can be tuned offline. One batch is the
-- ranked set shown together (rank 0 is the next move, 1–3 the alternatives). Written by service code
-- (asSystem) only; learners read their own rows.

create table public.recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  batch_id uuid not null,
  rank smallint not null check (rank between 0 and 3),
  action_kind text not null check (action_kind in ('continue_lesson', 'review_cards', 'remediate_concept', 'revisit_prerequisite', 'take_module_test')),
  -- The lesson, path, concept or module the action is about (depends on the kind, so no FK).
  target_id uuid not null,
  score numeric(5, 3) not null,
  features jsonb not null,
  reason text not null check (char_length(reason) between 1 and 500),
  model_version text not null check (char_length(model_version) between 1 and 40),
  created_at timestamptz not null default now(),
  constraint recommendations_batch_rank_key unique (batch_id, rank)
);
create index recommendations_user_path_idx on public.recommendations (user_id, path_id, created_at desc);

alter table public.recommendations enable row level security;

create policy recommendations_select_own on public.recommendations for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.recommendations to authenticated;
