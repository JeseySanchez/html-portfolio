-- Phase 3 / R2: search over a notebook's passages, by words and by meaning.
-- See docs/RESEARCH_LAB_PLAN.md, docs/DATABASE_SCHEMA.md §6 and docs/DECISIONS.md D-035.
--
-- Word search: a generated English tsvector with a GIN index. Meaning search: a Voyage embedding per
-- chunk (1024 dimensions), compared exactly within one notebook (at most 50 sources), so no
-- approximate index is needed yet and recall is perfect. An HNSW index arrives with search across
-- notebooks. Chunks carry their notebook so both searches filter without a join.

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
-- Supabase grants this already; stated here so the learner role can always compare vectors.
grant usage on schema extensions to authenticated;

alter table public.document_chunks add column notebook_id uuid references public.notebooks (id) on delete cascade;
update public.document_chunks c set notebook_id = s.notebook_id from public.sources s where s.id = c.source_id;
alter table public.document_chunks alter column notebook_id set not null;

alter table public.document_chunks
  add column tsv tsvector generated always as (to_tsvector('english'::regconfig, text)) stored,
  add column embedding extensions.vector(1024),
  add column embedding_model text check (embedding_model is null or char_length(embedding_model) <= 100);

create index document_chunks_notebook_idx on public.document_chunks (notebook_id, source_id, ordinal);
create index document_chunks_tsv_idx on public.document_chunks using gin (tsv);
