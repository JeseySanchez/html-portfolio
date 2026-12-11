-- Phase 3 / R4a: study materials made from a notebook's sources, with checked citations.
-- See docs/RESEARCH_LAB_PLAN.md, docs/DATABASE_SCHEMA.md §6 and docs/DECISIONS.md D-037.
--
-- A material is written by an `artifact.generate` job (generation_jobs.target_id = the material's
-- id), which reads the chosen sources whole, up to a cap. While the job runs, `status` is
-- 'pending' and the job carries progress and any failure; the finished text replaces `content` and
-- `status` becomes 'ready'. Content is Markdown with `[[n]]` markers that refer to
-- study_material_citations.ordinal n, and `[[?]]` for a claim whose citations failed the check.
-- Learners read, rename, edit and delete their own materials; everything else is server-written.

create table public.study_materials (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('summary', 'study_guide', 'glossary', 'outline', 'comparison', 'revision_sheet', 'discussion', 'mind_map')),
  title text not null check (char_length(title) between 1 and 200),
  -- An optional focus the learner gave ("chapters 3 and 4", "for the exam on Friday").
  focus text check (focus is null or char_length(focus) <= 500),
  status text not null default 'pending' check (status in ('pending', 'ready')),
  content text not null default '' check (char_length(content) <= 200000),
  -- The sources it was made from (kept as chosen; a removed source simply no longer matches a row).
  source_ids uuid[] not null check (cardinality(source_ids) between 1 and 50),
  -- Characters of source text sent, and citations dropped by validation.
  input_chars integer check (input_chars is null or input_chars >= 0),
  dropped_citations integer check (dropped_citations is null or dropped_citations >= 0),
  edited boolean not null default false,
  model text,
  prompt_id text,
  prompt_version integer,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index study_materials_notebook_idx on public.study_materials (notebook_id, created_at desc);
create index study_materials_user_idx on public.study_materials (user_id);

create table public.study_material_citations (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.study_materials (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  ordinal integer not null check (ordinal between 1 and 1000),
  source_id uuid references public.sources (id) on delete set null,
  chunk_id uuid references public.document_chunks (id) on delete set null,
  source_title text not null check (char_length(source_title) between 1 and 300),
  page_start integer,
  page_end integer,
  char_start integer not null check (char_start >= 0),
  char_end integer not null,
  quote text not null check (char_length(quote) between 1 and 4000),
  constraint study_material_citations_range check (char_end > char_start),
  constraint study_material_citations_ordinal_key unique (material_id, ordinal)
);
create index study_material_citations_source_idx on public.study_material_citations (source_id);
create index study_material_citations_chunk_idx on public.study_material_citations (chunk_id);

alter table public.study_materials enable row level security;
alter table public.study_material_citations enable row level security;

create policy study_materials_select_own on public.study_materials for select to authenticated
  using (user_id = (select auth.uid()));
create policy study_materials_delete_own on public.study_materials for delete to authenticated
  using (user_id = (select auth.uid()));
-- Renaming and editing, only once written.
create policy study_materials_update_own on public.study_materials for update to authenticated
  using (user_id = (select auth.uid()) and status = 'ready')
  with check (user_id = (select auth.uid()) and status = 'ready');
grant select, delete on public.study_materials to authenticated;
grant update (title, content, edited, updated_at) on public.study_materials to authenticated;

create policy study_material_citations_select_own on public.study_material_citations for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.study_material_citations to authenticated;
