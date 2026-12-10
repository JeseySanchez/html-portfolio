-- Phase 2A: concept graph, learning paths (modules, lessons, objectives), enrollments,
-- and the background job queue (generation_jobs). See docs/DATABASE_SCHEMA.md §2 and §9, D-021.

-- ---------------------------------------------------------------------------
-- Concept graph (shared catalogue, written only by services: Pattern C)
-- ---------------------------------------------------------------------------
create table public.concepts (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid references public.subjects (id) on delete restrict,
  slug text not null check (char_length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 120),
  summary text check (summary is null or char_length(summary) <= 500),
  difficulty smallint not null default 2 check (difficulty between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- De-duplication key. Concepts without a subject still de-duplicate by slug.
  constraint concepts_subject_slug_key unique nulls not distinct (subject_id, slug)
);
create trigger concepts_updated_at before update on public.concepts
  for each row execute function public.set_updated_at();

-- For kind = 'prerequisite': from_concept must be learned before to_concept. The domain layer keeps
-- the prerequisite graph acyclic (packages/core/src/domain/graph.ts).
create table public.concept_edges (
  from_concept_id uuid not null references public.concepts (id) on delete cascade,
  to_concept_id uuid not null references public.concepts (id) on delete cascade,
  kind text not null check (kind in ('prerequisite', 'related', 'part_of', 'applies_to')),
  weight numeric(4, 3) not null default 1 check (weight > 0 and weight <= 1),
  created_at timestamptz not null default now(),
  primary key (from_concept_id, to_concept_id, kind),
  constraint concept_edges_no_self check (from_concept_id <> to_concept_id)
);
create index concept_edges_to_idx on public.concept_edges (to_concept_id, kind);

-- ---------------------------------------------------------------------------
-- Background jobs (queue + user-visible status in one table, D-021)
-- ---------------------------------------------------------------------------
create table public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]+\.[a-z_]+$'),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  progress smallint not null default 0 check (progress between 0 and 100),
  stage text check (stage is null or char_length(stage) <= 120),
  payload jsonb not null default '{}'::jsonb,
  result_ref jsonb,
  -- Shown to the user. Never contains stack traces or provider messages.
  error_message text check (error_message is null or char_length(error_message) <= 500),
  -- Internal diagnostics. Not readable by users.
  last_error text,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 100),
  attempts smallint not null default 0,
  max_attempts smallint not null default 3 check (max_attempts between 1 and 10),
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint generation_jobs_idempotency_key unique (user_id, kind, idempotency_key)
);
create index generation_jobs_claim_idx on public.generation_jobs (run_at) where status in ('queued', 'running');
create index generation_jobs_user_idx on public.generation_jobs (user_id, created_at desc);
create trigger generation_jobs_updated_at before update on public.generation_jobs
  for each row execute function public.set_updated_at();

-- Wakes idle workers immediately (they also poll, so a missed notification only adds latency).
create or replace function public.notify_job_enqueued() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_notify('lumen_jobs', new.kind);
  return new;
end $$;
revoke all on function public.notify_job_enqueued() from public, anon, authenticated;
create trigger generation_jobs_notify after insert on public.generation_jobs
  for each row execute function public.notify_job_enqueued();

-- ---------------------------------------------------------------------------
-- Learning paths
-- ---------------------------------------------------------------------------
create table public.learning_paths (
  id uuid primary key default gen_random_uuid(),
  -- null = public template (none yet); otherwise a learner's own path.
  owner_id uuid references auth.users (id) on delete cascade,
  subject_id uuid references public.subjects (id) on delete set null,
  goal_id uuid references public.learning_goals (id) on delete set null,
  title text not null check (char_length(title) between 3 and 200),
  description text check (description is null or char_length(description) <= 2000),
  level_from smallint not null default 0 check (level_from between 0 and 5),
  level_to smallint not null default 3 check (level_to between 0 and 5),
  estimated_minutes integer not null default 0 check (estimated_minutes >= 0),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  origin text not null default 'ai' check (origin in ('template', 'ai', 'custom')),
  generation_job_id uuid references public.generation_jobs (id) on delete set null,
  prompt_id text,
  prompt_version integer,
  model text,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint learning_paths_levels check (level_to >= level_from)
);
-- Once accepted, a path never returns to draft (drafts are freely editable; accepted paths carry progress).
create or replace function public.guard_path_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and new.status = 'draft' then
    raise exception 'an accepted learning path cannot return to draft' using errcode = 'check_violation';
  end if;
  if old.accepted_at is not null and new.accepted_at is distinct from old.accepted_at then
    raise exception 'accepted_at cannot change once set' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.guard_path_status() from public, anon, authenticated;

create index learning_paths_owner_idx on public.learning_paths (owner_id, status, updated_at desc);
create trigger learning_paths_updated_at before update on public.learning_paths
  for each row execute function public.set_updated_at();
create trigger learning_paths_guard_status before update on public.learning_paths
  for each row execute function public.guard_path_status();

create table public.path_prerequisites (
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  primary key (path_id, concept_id)
);

create table public.modules (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  position integer not null check (position >= 0),
  title text not null check (char_length(title) between 1 and 200),
  summary text check (summary is null or char_length(summary) <= 1000),
  milestone boolean not null default false,
  created_at timestamptz not null default now(),
  -- Deferred so two rows can swap positions inside one transaction.
  constraint modules_position_key unique (path_id, position) deferrable initially deferred,
  constraint modules_id_path_key unique (id, path_id)
);

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null,
  -- Denormalised from modules so RLS policies need one join, not two. The composite foreign key
  -- guarantees it always matches the module's path.
  path_id uuid not null,
  position integer not null check (position >= 0),
  title text not null check (char_length(title) between 1 and 200),
  kind text not null default 'lesson' check (kind in ('lesson', 'exercise', 'review')),
  est_minutes smallint not null default 15 check (est_minutes between 1 and 240),
  created_at timestamptz not null default now(),
  constraint lessons_position_key unique (module_id, position) deferrable initially deferred,
  constraint lessons_id_path_key unique (id, path_id),
  constraint lessons_module_fk foreign key (module_id, path_id) references public.modules (id, path_id) on delete cascade
);
create index lessons_path_idx on public.lessons (path_id);

create table public.learning_objectives (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null,
  path_id uuid not null,
  position integer not null check (position >= 0),
  statement text not null check (char_length(statement) between 3 and 400),
  bloom_level text not null check (bloom_level in ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')),
  constraint learning_objectives_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index learning_objectives_lesson_idx on public.learning_objectives (lesson_id, position);

create table public.objective_concepts (
  objective_id uuid not null references public.learning_objectives (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  primary key (objective_id, concept_id)
);
create index objective_concepts_concept_idx on public.objective_concepts (concept_id);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'dropped')),
  started_at timestamptz not null default now(),
  target_date date,
  updated_at timestamptz not null default now(),
  constraint enrollments_user_path_key unique (user_id, path_id)
);
create trigger enrollments_updated_at before update on public.enrollments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.concepts enable row level security;
alter table public.concept_edges enable row level security;
alter table public.generation_jobs enable row level security;
alter table public.learning_paths enable row level security;
alter table public.path_prerequisites enable row level security;
alter table public.modules enable row level security;
alter table public.lessons enable row level security;
alter table public.learning_objectives enable row level security;
alter table public.objective_concepts enable row level security;
alter table public.enrollments enable row level security;

-- Concept graph: readable catalogue; writes only by services.
create policy concepts_read on public.concepts for select to authenticated using (true);
create policy concept_edges_read on public.concept_edges for select to authenticated using (true);
grant select on public.concepts, public.concept_edges to authenticated;

-- Jobs: a user sees the status of their own jobs (not payload or internal error detail). No client writes.
create policy generation_jobs_select_own on public.generation_jobs for select to authenticated
  using (user_id = (select auth.uid()));
grant select (id, user_id, kind, status, progress, stage, result_ref, error_message, created_at, updated_at, finished_at)
  on public.generation_jobs to authenticated;

-- Paths: owners (and everyone, for templates) can read. Owners can rename, change status and delete.
-- Paths are created only by services (generation, templates).
create policy learning_paths_select on public.learning_paths for select to authenticated
  using (owner_id = (select auth.uid()) or owner_id is null);
create policy learning_paths_update_own on public.learning_paths for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy learning_paths_delete_own on public.learning_paths for delete to authenticated
  using (owner_id = (select auth.uid()));
grant select, delete on public.learning_paths to authenticated;
grant update (title, description, status, accepted_at) on public.learning_paths to authenticated;

-- Path children: readable through a readable path; editable only while the owner's path is a draft.
create policy path_prerequisites_select on public.path_prerequisites for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
grant select on public.path_prerequisites to authenticated;

create policy modules_select on public.modules for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
create policy modules_update_draft on public.modules for update to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'))
  with check (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'));
create policy modules_delete_draft on public.modules for delete to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'));
grant select, delete on public.modules to authenticated;
grant update (title, summary, position) on public.modules to authenticated;

create policy lessons_select on public.lessons for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
create policy lessons_update_draft on public.lessons for update to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'))
  with check (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'));
create policy lessons_delete_draft on public.lessons for delete to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid()) and p.status = 'draft'));
grant select, delete on public.lessons to authenticated;
grant update (title, position) on public.lessons to authenticated;

create policy learning_objectives_select on public.learning_objectives for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
grant select on public.learning_objectives to authenticated;

create policy objective_concepts_select on public.objective_concepts for select to authenticated
  using (exists (
    select 1 from public.learning_objectives o join public.learning_paths p on p.id = o.path_id
    where o.id = objective_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
grant select on public.objective_concepts to authenticated;

-- Enrollments: own rows; only into a path the user can see.
create policy enrollments_select_own on public.enrollments for select to authenticated
  using (user_id = (select auth.uid()));
create policy enrollments_insert_own on public.enrollments for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.learning_paths p where p.id = path_id and (p.owner_id = (select auth.uid()) or p.owner_id is null)));
create policy enrollments_update_own on public.enrollments for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert (user_id, path_id, status, target_date) on public.enrollments to authenticated;
grant update (status, target_date) on public.enrollments to authenticated;
