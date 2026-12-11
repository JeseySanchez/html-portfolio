-- Research Lab R5: a course (learning path) made from a notebook's sources (D-040).
-- The path remembers its notebook; each lesson keeps the passages the course design assigned to it, and
-- each lesson version written from them keeps its checked citations (same shape as study material
-- citations). Removing a source drops its passages from unwritten lessons and leaves citations with their
-- quote but without the link; deleting the notebook keeps the path.

alter table public.learning_paths add column notebook_id uuid references public.notebooks (id) on delete set null;
create index learning_paths_notebook_idx on public.learning_paths (notebook_id) where notebook_id is not null;

create table public.lesson_passages (
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  chunk_id uuid not null references public.document_chunks (id) on delete cascade,
  position smallint not null check (position between 1 and 40),
  primary key (lesson_id, chunk_id)
);
create index lesson_passages_path_idx on public.lesson_passages (path_id);
create index lesson_passages_chunk_idx on public.lesson_passages (chunk_id);

create table public.lesson_citations (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.lesson_versions (id) on delete cascade,
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  ordinal integer not null check (ordinal between 1 and 1000),
  source_id uuid references public.sources (id) on delete set null,
  chunk_id uuid references public.document_chunks (id) on delete set null,
  source_title text not null check (char_length(source_title) between 1 and 300),
  page_start integer,
  page_end integer,
  char_start integer not null check (char_start >= 0),
  char_end integer not null,
  quote text not null check (char_length(quote) between 1 and 4000),
  constraint lesson_citations_range check (char_end > char_start),
  constraint lesson_citations_ordinal_key unique (version_id, ordinal)
);
create index lesson_citations_path_idx on public.lesson_citations (path_id);
create index lesson_citations_source_idx on public.lesson_citations (source_id);
create index lesson_citations_chunk_idx on public.lesson_citations (chunk_id);

-- Readable through a readable path, like lesson versions. Written only by services (the worker).
alter table public.lesson_passages enable row level security;
alter table public.lesson_citations enable row level security;
create policy lesson_passages_select on public.lesson_passages for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid())));
create policy lesson_citations_select on public.lesson_citations for select to authenticated
  using (exists (select 1 from public.learning_paths p where p.id = path_id and p.owner_id = (select auth.uid())));
grant select on public.lesson_passages to authenticated;
grant select on public.lesson_citations to authenticated;
