-- Phase 2 / F8: lesson content (versioned), lesson progress, reading preferences.
-- See docs/DATABASE_SCHEMA.md §2 and docs/DECISIONS.md D-024.

-- ---------------------------------------------------------------------------
-- Jobs: which object a job is about, so the UI can find "the lesson being written" without reading payloads.
-- ---------------------------------------------------------------------------
alter table public.generation_jobs add column target_id uuid;
create index generation_jobs_target_idx on public.generation_jobs (target_id, created_at desc) where target_id is not null;
grant select (target_id) on public.generation_jobs to authenticated;

-- ---------------------------------------------------------------------------
-- Lesson versions: content is generated on first open and never edited in place. A regeneration is a
-- new version; lessons.current_version_id points at the one shown.
-- ---------------------------------------------------------------------------
create table public.lesson_versions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null,
  path_id uuid not null,
  version integer not null check (version >= 1),
  status text not null default 'generating' check (status in ('generating', 'ready', 'failed')),
  -- Grows while status = 'generating' (the worker writes partial text so the page can show it live).
  content_md text not null default '' check (char_length(content_md) <= 200000),
  -- What the learner asked for when regenerating (null for the first version).
  adjustment text check (adjustment is null or adjustment in ('simpler', 'deeper', 'more_examples', 'fresh')),
  generated_by text not null default 'ai' check (generated_by in ('ai', 'human')),
  prompt_id text,
  prompt_version integer,
  model text,
  generation_job_id uuid unique references public.generation_jobs (id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint lesson_versions_lesson_version_key unique (lesson_id, version),
  constraint lesson_versions_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index lesson_versions_path_idx on public.lesson_versions (path_id);

-- Ready versions are immutable.
create or replace function public.guard_lesson_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'ready' and (new.content_md is distinct from old.content_md or new.status is distinct from old.status) then
    raise exception 'A ready lesson version cannot be changed; create a new version instead';
  end if;
  return new;
end $$;
revoke all on function public.guard_lesson_version() from public, anon, authenticated;
create trigger lesson_versions_guard before update on public.lesson_versions
  for each row execute function public.guard_lesson_version();

alter table public.lessons add column current_version_id uuid references public.lesson_versions (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Lesson progress. Completion is not mastery (docs/PRODUCT_REQUIREMENTS.md): it only records reading.
-- ---------------------------------------------------------------------------
create table public.lesson_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id uuid not null,
  path_id uuid not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  -- Fraction of the lesson scrolled through (0–1), to return the reader to where they were.
  last_position numeric(4, 3) not null default 0 check (last_position between 0 and 1),
  time_spent_sec integer not null default 0 check (time_spent_sec between 0 and 86400),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id),
  constraint lesson_progress_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index lesson_progress_path_idx on public.lesson_progress (user_id, path_id);
create trigger lesson_progress_updated_at before update on public.lesson_progress
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Reading preferences (text size already lives in font_scale).
-- ---------------------------------------------------------------------------
alter table public.learning_preferences
  add column reading_font text not null default 'serif' check (reading_font in ('sans', 'serif')),
  add column reading_width text not null default 'standard' check (reading_width in ('narrow', 'standard', 'wide')),
  add column reading_spacing text not null default 'standard' check (reading_spacing in ('standard', 'relaxed'));
grant update (reading_font, reading_width, reading_spacing) on public.learning_preferences to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.lesson_versions enable row level security;
alter table public.lesson_progress enable row level security;

-- Versions: readable through a readable path. Written only by services (the worker).
create policy lesson_versions_select on public.lesson_versions for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
grant select on public.lesson_versions to authenticated;

-- Progress: own rows, only for lessons in a path the user can see.
create policy lesson_progress_select_own on public.lesson_progress for select to authenticated
  using (user_id = (select auth.uid()));
create policy lesson_progress_insert_own on public.lesson_progress for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
create policy lesson_progress_update_own on public.lesson_progress for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert (user_id, lesson_id, path_id, status, last_position, time_spent_sec, completed_at) on public.lesson_progress to authenticated;
grant update (status, last_position, time_spent_sec, completed_at) on public.lesson_progress to authenticated;
