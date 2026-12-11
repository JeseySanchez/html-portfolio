-- Research Lab R4b: flashcards and quizzes written from a notebook's sources.
-- See docs/DATABASE_SCHEMA.md §5 and §3, docs/DECISIONS.md D-038.
--
-- Source cards and quizzes reuse the course tables (F11 flashcards, F10 assessments) so they share
-- the FSRS review queue, the quiz player and grading. A card or quiz now belongs to exactly one of:
-- a lesson of a learning path (course), or a notebook (sources). Each source card and question keeps
-- the passage it was written from: a snapshot (title, pages, quote) plus offsets in
-- source_texts.text for opening the reader at it. Removing the source keeps the card and its quote,
-- without the link. Source cards practise no course concepts, so they never move the learner model.

-- ---------------------------------------------------------------------------
-- Flashcards
-- ---------------------------------------------------------------------------
alter table public.flashcards
  alter column lesson_id drop not null,
  alter column path_id drop not null,
  add column notebook_id uuid references public.notebooks (id) on delete cascade,
  add column source_id uuid references public.sources (id) on delete set null,
  add column chunk_id uuid references public.document_chunks (id) on delete set null,
  add column source_title text check (source_title is null or char_length(source_title) between 1 and 300),
  add column page_start integer,
  add column page_end integer,
  add column char_start integer check (char_start is null or char_start >= 0),
  add column char_end integer,
  add column quote text check (quote is null or char_length(quote) between 1 and 1000),
  -- A lesson card (lesson and path) or a notebook card, never both or neither.
  add constraint flashcards_scope check (
    (lesson_id is null) = (path_id is null) and (lesson_id is null) = (notebook_id is not null)
  ),
  -- A passage is all there or not at all, and only on notebook cards.
  add constraint flashcards_passage check (
    (quote is null) = (source_title is null)
    and (quote is null) = (char_start is null)
    and (quote is null) = (char_end is null)
    and (char_end is null or char_end > char_start)
    and (quote is null or notebook_id is not null)
  );
create index flashcards_notebook_idx on public.flashcards (user_id, notebook_id, created_at) where notebook_id is not null;
create index flashcards_source_idx on public.flashcards (source_id) where source_id is not null;
create index flashcards_chunk_idx on public.flashcards (chunk_id) where chunk_id is not null;

-- Reviews of notebook cards belong to no path.
alter table public.card_reviews alter column path_id drop not null;

-- The learner insert policy (manual cards) still requires a lesson they can read: notebook cards
-- are written by the server only, and the insert grant does not include notebook_id.

-- ---------------------------------------------------------------------------
-- Assessments
-- ---------------------------------------------------------------------------
alter table public.assessments drop constraint assessments_kind_check;
alter table public.assessments
  alter column path_id drop not null,
  alter column module_id drop not null,
  add column notebook_id uuid references public.notebooks (id) on delete cascade,
  add constraint assessments_kind_check check (kind in ('lesson_quiz', 'module_test', 'source_quiz')),
  -- A source quiz belongs to a notebook; lesson quizzes and module tests to a module of a path.
  add constraint assessments_notebook_scope check (
    (kind = 'source_quiz') = (notebook_id is not null)
    and (notebook_id is null) = (path_id is not null)
    and (path_id is null) = (module_id is null)
  );
create index assessments_owner_notebook_idx on public.assessments (owner_id, notebook_id, created_at desc) where notebook_id is not null;

-- The passage a source question was written from. Not granted to learners: like the answer key,
-- it would give the answer away, so the server returns it once the question is answered.
alter table public.questions
  add column source_id uuid references public.sources (id) on delete set null,
  add column chunk_id uuid references public.document_chunks (id) on delete set null,
  add column source_title text check (source_title is null or char_length(source_title) between 1 and 300),
  add column page_start integer,
  add column page_end integer,
  add column char_start integer check (char_start is null or char_start >= 0),
  add column char_end integer,
  add column quote text check (quote is null or char_length(quote) between 1 and 1000),
  add constraint questions_passage check (
    (quote is null) = (source_title is null)
    and (quote is null) = (char_start is null)
    and (quote is null) = (char_end is null)
    and (char_end is null or char_end > char_start)
  );
create index questions_source_idx on public.questions (source_id) where source_id is not null;
create index questions_chunk_idx on public.questions (chunk_id) where chunk_id is not null;
