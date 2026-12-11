-- Phase 3 / R1: notebooks, sources and their text, for the Research Lab.
-- See docs/RESEARCH_LAB_PLAN.md, docs/DATABASE_SCHEMA.md §6 and docs/DECISIONS.md D-034.
--
-- Files live in a private Storage bucket ("sources") under <user_id>/<source_id>. Learners can read
-- their own rows; every write goes through service code (asSystem) so that limits are enforced and
-- stored files are always removed with their rows. Embeddings and full-text search arrive in R2.

create table public.notebooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notebooks_user_idx on public.notebooks (user_id, updated_at desc);
create trigger notebooks_updated_at before update on public.notebooks
  for each row execute function public.set_updated_at();

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('pdf', 'docx', 'txt', 'md', 'text')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  -- The original file, as named by the learner (null for pasted text).
  file_name text check (file_name is null or char_length(file_name) <= 255),
  storage_path text not null check (char_length(storage_path) <= 200),
  bytes integer not null check (bytes between 0 and 26214400),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  -- uploading: waiting for the browser to finish sending the file.
  status text not null default 'uploading' check (status in ('uploading', 'pending', 'processing', 'ready', 'failed')),
  error text check (error is null or char_length(error) <= 500),
  -- pages, words, chars, chunks, parts (filled in by the ingest job).
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ready_at timestamptz
);
create index sources_notebook_idx on public.sources (notebook_id, created_at);
create index sources_user_idx on public.sources (user_id);
-- The same file once per notebook (checked by the ingest job, guaranteed here).
create unique index sources_notebook_sha_key on public.sources (notebook_id, sha256) where sha256 is not null;
create trigger sources_updated_at before update on public.sources
  for each row execute function public.set_updated_at();

-- The normalised text of a source, and the parts the reader shows one at a time (pages for PDFs,
-- sections for other documents): [{ "start": int, "end": int, "page": int?, "title": text? }].
create table public.source_texts (
  source_id uuid primary key references public.sources (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  text text not null,
  parts jsonb not null default '[]'::jsonb,
  outline jsonb not null default '[]'::jsonb
);
create index source_texts_user_idx on public.source_texts (user_id);

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.sources (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  text text not null check (char_length(text) between 1 and 8000),
  token_count integer not null check (token_count > 0),
  page_start integer check (page_start is null or page_start >= 1),
  page_end integer check (page_end is null or page_end >= page_start),
  heading_path text[] not null default '{}',
  -- Offsets into source_texts.text: text = substr(source text, char_start + 1, char_end - char_start).
  char_start integer not null check (char_start >= 0),
  char_end integer not null check (char_end > char_start),
  constraint document_chunks_source_ordinal_key unique (source_id, ordinal)
);
create index document_chunks_user_idx on public.document_chunks (user_id);

alter table public.notebooks enable row level security;
alter table public.sources enable row level security;
alter table public.source_texts enable row level security;
alter table public.document_chunks enable row level security;

create policy notebooks_select_own on public.notebooks for select to authenticated
  using (user_id = (select auth.uid()));
create policy sources_select_own on public.sources for select to authenticated
  using (user_id = (select auth.uid()));
create policy source_texts_select_own on public.source_texts for select to authenticated
  using (user_id = (select auth.uid()));
create policy document_chunks_select_own on public.document_chunks for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.notebooks, public.sources, public.source_texts, public.document_chunks to authenticated;

-- The private bucket. Only the server (service role) and signed URLs it issues can reach it: no
-- storage.objects policies are granted to learners. Skipped where Storage isn't installed (tests).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('sources', 'sources', false, 26214400)
    on conflict (id) do nothing;
  end if;
end $$;
