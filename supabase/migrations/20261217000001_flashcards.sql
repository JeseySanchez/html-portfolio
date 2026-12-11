-- Phase 2b / F11: flashcards and spaced-repetition review (FSRS).
-- See docs/DATABASE_SCHEMA.md §5 and docs/DECISIONS.md D-030.
--
-- A card's text is the learner's own (they may write, edit, suspend and delete cards through RLS,
-- like notes). Its schedule, review log and concept links are written by server code only
-- (asSystem): the schedule must come from the scheduler, and reviews feed the learner model.
--
-- MVP: a path is the deck. Every card belongs to a lesson of one of the learner's paths.

create table public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lesson_id uuid not null,
  path_id uuid not null,
  type text not null default 'basic' check (type in ('basic', 'cloze')),
  -- basic: the question. cloze: a sentence with exactly one {{hidden part}}.
  front text not null check (char_length(btrim(front)) between 1 and 1000),
  -- basic: the answer. cloze: optional extra context shown with the answer.
  back text not null default '' check (char_length(back) <= 2000),
  origin text not null default 'manual' check (origin in ('ai', 'manual')),
  generation_job_id uuid references public.generation_jobs (id) on delete set null,
  suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint flashcards_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade,
  constraint flashcards_basic_has_answer check (type = 'cloze' or char_length(btrim(back)) >= 1),
  -- The exact shape (one hidden part, not empty) is validated by the app; the database checks the basics.
  constraint flashcards_cloze_shape check (type = 'basic' or strpos(front, '}}') > strpos(front, '{{') + 2 and strpos(front, '{{') > 0)
);
create index flashcards_user_path_idx on public.flashcards (user_id, path_id, created_at);
create index flashcards_lesson_idx on public.flashcards (user_id, lesson_id, created_at);
create index flashcards_job_idx on public.flashcards (generation_job_id) where generation_job_id is not null;
create trigger flashcards_updated_at before update on public.flashcards
  for each row execute function public.set_updated_at();

-- Concepts an AI card practises (manual cards have none and so never move the learner model).
create table public.flashcard_concepts (
  card_id uuid not null references public.flashcards (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  primary key (card_id, concept_id)
);
create index flashcard_concepts_concept_idx on public.flashcard_concepts (concept_id);

-- FSRS memory state, one row per card, created with the card. `version` guards against two
-- reviews of the same card racing (optimistic concurrency).
create table public.card_schedules (
  card_id uuid primary key references public.flashcards (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 0 new, 1 learning, 2 review, 3 relearning (ts-fsrs State).
  state smallint not null default 0 check (state between 0 and 3),
  due_at timestamptz not null default now(),
  stability double precision not null default 0 check (stability >= 0),
  difficulty double precision not null default 0 check (difficulty >= 0),
  elapsed_days integer not null default 0 check (elapsed_days >= 0),
  scheduled_days integer not null default 0 check (scheduled_days >= 0),
  learning_steps integer not null default 0 check (learning_steps >= 0),
  reps integer not null default 0 check (reps >= 0),
  lapses integer not null default 0 check (lapses >= 0),
  last_review_at timestamptz,
  version integer not null default 0,
  updated_at timestamptz not null default now()
);
create index card_schedules_due_idx on public.card_schedules (user_id, due_at);

-- Append-only review log (also the data a future per-learner FSRS optimiser trains on).
create table public.card_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id uuid not null references public.flashcards (id) on delete cascade,
  path_id uuid not null,
  -- 1 again, 2 hard, 3 good, 4 easy.
  rating smallint not null check (rating between 1 and 4),
  state_before smallint not null check (state_before between 0 and 3),
  due_before timestamptz not null,
  stability_after double precision not null,
  difficulty_after double precision not null,
  elapsed_days integer not null check (elapsed_days >= 0),
  scheduled_days integer not null check (scheduled_days >= 0),
  duration_ms integer check (duration_ms is null or duration_ms between 0 and 3600000),
  reviewed_at timestamptz not null default now()
);
create index card_reviews_user_idx on public.card_reviews (user_id, reviewed_at desc);
create index card_reviews_card_idx on public.card_reviews (card_id, reviewed_at desc);

-- Every card starts with a "new" schedule, whoever inserted it.
create function public.create_card_schedule() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.card_schedules (card_id, user_id, due_at) values (new.id, new.user_id, new.created_at);
  return new;
end;
$$;
revoke execute on function public.create_card_schedule() from public;
create trigger flashcards_schedule after insert on public.flashcards
  for each row execute function public.create_card_schedule();

-- Cap per learner (generous; protects the table from a script writing without end).
create function public.enforce_flashcard_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('flashcards:' || new.user_id::text, 0));
  select count(*) into n from public.flashcards where user_id = new.user_id;
  if n >= 10000 then
    raise exception 'limit reached: 10000 per learner' using errcode = 'P0001', hint = 'flashcard_cap';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_flashcard_cap() from public;
create trigger flashcards_cap before insert on public.flashcards
  for each row execute function public.enforce_flashcard_cap();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.flashcards enable row level security;
alter table public.flashcard_concepts enable row level security;
alter table public.card_schedules enable row level security;
alter table public.card_reviews enable row level security;

-- Learners write cards only for lessons they can read (lessons RLS applies inside the subquery).
create policy flashcards_select_own on public.flashcards for select to authenticated
  using (user_id = (select auth.uid()));
create policy flashcards_insert_own on public.flashcards for insert to authenticated
  with check (user_id = (select auth.uid()) and origin = 'manual' and exists (select 1 from public.lessons l where l.id = lesson_id));
create policy flashcards_update_own on public.flashcards for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy flashcards_delete_own on public.flashcards for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.flashcards to authenticated;
-- No origin or generation_job_id: a learner's card is always manual.
grant insert (user_id, lesson_id, path_id, type, front, back) on public.flashcards to authenticated;
grant update (front, back, suspended) on public.flashcards to authenticated;

create policy flashcard_concepts_select_own on public.flashcard_concepts for select to authenticated
  using (exists (select 1 from public.flashcards f where f.id = card_id and f.user_id = (select auth.uid())));
grant select on public.flashcard_concepts to authenticated;

create policy card_schedules_select_own on public.card_schedules for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.card_schedules to authenticated;

create policy card_reviews_select_own on public.card_reviews for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.card_reviews to authenticated;
