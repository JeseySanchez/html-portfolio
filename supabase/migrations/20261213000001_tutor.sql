-- Phase 2 / F12: AI tutor conversations and messages.
-- See docs/DATABASE_SCHEMA.md §2 and docs/DECISIONS.md D-026.
--
-- All writes go through server code (asSystem): a learner must never be able to insert an assistant
-- message or change what the tutor said through the public REST API. Learners may read their own
-- rows, rate an answer (feedback) and delete a whole conversation ("Clear conversation").

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'tutor' check (kind in ('tutor')),
  -- What the conversation is about. MVP: one tutor conversation per (user, lesson).
  context_type text not null default 'lesson' check (context_type in ('lesson')),
  lesson_id uuid not null,
  path_id uuid not null,
  title text check (title is null or char_length(title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_user_lesson_key unique (user_id, lesson_id),
  constraint conversations_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index conversations_path_idx on public.conversations (user_id, path_id);
create trigger conversations_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  -- Markdown. Assistant messages grow while status = 'streaming'.
  content text not null default '' check (char_length(content) <= 40000),
  -- Tutoring mode the learner chose for this exchange.
  mode text not null check (mode in ('explain_simply', 'socratic', 'step_by_step', 'real_world')),
  -- Part of the lesson the learner selected when asking (user messages only).
  quote text check (quote is null or char_length(quote) <= 2000),
  status text not null default 'complete' check (status in ('streaming', 'complete', 'stopped', 'failed')),
  model text,
  prompt_id text,
  prompt_version integer,
  input_tokens integer,
  output_tokens integer,
  feedback smallint check (feedback is null or feedback in (-1, 1)),
  -- clock_timestamp, not now(): a question and its answer are inserted in one transaction and must sort in order.
  created_at timestamptz not null default clock_timestamp(),
  constraint messages_quote_user_only check (quote is null or role = 'user'),
  constraint messages_feedback_assistant_only check (feedback is null or role = 'assistant')
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_user_idx on public.messages (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create policy conversations_select_own on public.conversations for select to authenticated
  using (user_id = (select auth.uid()));
create policy conversations_delete_own on public.conversations for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.conversations to authenticated;

create policy messages_select_own on public.messages for select to authenticated
  using (user_id = (select auth.uid()));
-- Feedback only, and only on finished assistant messages.
create policy messages_feedback_own on public.messages for update to authenticated
  using (user_id = (select auth.uid()) and role = 'assistant' and status in ('complete', 'stopped'))
  with check (user_id = (select auth.uid()));
grant select on public.messages to authenticated;
grant update (feedback) on public.messages to authenticated;
