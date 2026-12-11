-- Phase 3 / R3: questions answered from a notebook's sources, with checked citations.
-- See docs/RESEARCH_LAB_PLAN.md, docs/DATABASE_SCHEMA.md §6 and docs/DECISIONS.md D-036.
--
-- One conversation per notebook, so messages hang off the notebook directly (the tutor's
-- `conversations` table stays lesson-only). An assistant message's content is Markdown with citation
-- markers: `[[n]]` refers to research_citations.ordinal n of that message, `[[?]]` marks a claim
-- whose citations failed validation. All writes go through server code (asSystem); learners read
-- their own rows, rate answers and clear the conversation.

create table public.research_messages (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '' check (char_length(content) <= 40000),
  mode text not null check (mode in ('ask', 'summarise', 'compare', 'contradictions', 'concepts')),
  status text not null default 'complete' check (status in ('streaming', 'complete', 'stopped', 'failed')),
  -- Passages sent with the question, and how many citations were dropped by validation (assistant only).
  passage_count integer check (passage_count is null or passage_count between 0 and 100),
  dropped_citations integer check (dropped_citations is null or dropped_citations >= 0),
  model text,
  prompt_id text,
  prompt_version integer,
  input_tokens integer,
  output_tokens integer,
  feedback smallint check (feedback is null or feedback in (-1, 1)),
  -- clock_timestamp: a question and its answer are inserted in one transaction and must sort in order.
  created_at timestamptz not null default clock_timestamp(),
  constraint research_messages_feedback_assistant_only check (feedback is null or role = 'assistant')
);
create index research_messages_notebook_idx on public.research_messages (notebook_id, created_at);
create index research_messages_user_idx on public.research_messages (user_id, created_at desc);

create table public.research_citations (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.research_messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The number shown in the answer ([[n]]).
  ordinal integer not null check (ordinal between 1 and 200),
  -- Kept as a snapshot: removing a source leaves the citation readable, without a link.
  source_id uuid references public.sources (id) on delete set null,
  chunk_id uuid references public.document_chunks (id) on delete set null,
  source_title text not null check (char_length(source_title) between 1 and 300),
  page_start integer,
  page_end integer,
  -- Offsets of the cited sentences in source_texts.text, for opening the reader at them.
  char_start integer not null check (char_start >= 0),
  char_end integer not null,
  quote text not null check (char_length(quote) between 1 and 4000),
  constraint research_citations_range check (char_end > char_start),
  constraint research_citations_ordinal_key unique (message_id, ordinal)
);
create index research_citations_source_idx on public.research_citations (source_id);
create index research_citations_chunk_idx on public.research_citations (chunk_id);

alter table public.research_messages enable row level security;
alter table public.research_citations enable row level security;

create policy research_messages_select_own on public.research_messages for select to authenticated
  using (user_id = (select auth.uid()));
-- "Clear conversation".
create policy research_messages_delete_own on public.research_messages for delete to authenticated
  using (user_id = (select auth.uid()));
-- Feedback only, and only on finished answers.
create policy research_messages_feedback_own on public.research_messages for update to authenticated
  using (user_id = (select auth.uid()) and role = 'assistant' and status in ('complete', 'stopped'))
  with check (user_id = (select auth.uid()));
grant select, delete on public.research_messages to authenticated;
grant update (feedback) on public.research_messages to authenticated;

create policy research_citations_select_own on public.research_citations for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.research_citations to authenticated;
