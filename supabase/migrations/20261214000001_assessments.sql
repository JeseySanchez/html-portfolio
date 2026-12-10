-- Phase 2 / F10: assessments (lesson quizzes and module tests), attempts and graded responses.
-- See docs/DATABASE_SCHEMA.md §3 and docs/DECISIONS.md D-027.
--
-- Everything here is written by server code (asSystem). Learners can read their own assessments,
-- attempts and responses, and the public part of each question, but never the answer key or the
-- explanation before answering (column grants), and never write a grade themselves.

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  path_id uuid not null,
  module_id uuid not null,
  -- Set for a lesson quiz; null for a module test.
  lesson_id uuid,
  kind text not null check (kind in ('lesson_quiz', 'module_test')),
  title text not null check (char_length(title) between 1 and 200),
  question_count integer not null check (question_count between 1 and 30),
  generated_by text not null default 'ai' check (generated_by in ('ai', 'human')),
  generation_job_id uuid unique references public.generation_jobs (id) on delete set null,
  prompt_id text,
  prompt_version integer,
  model text,
  created_at timestamptz not null default now(),
  constraint assessments_kind_scope check ((kind = 'lesson_quiz') = (lesson_id is not null)),
  constraint assessments_module_fk foreign key (module_id, path_id) references public.modules (id, path_id) on delete cascade,
  constraint assessments_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index assessments_owner_lesson_idx on public.assessments (owner_id, lesson_id, created_at desc) where lesson_id is not null;
create index assessments_owner_module_idx on public.assessments (owner_id, module_id, created_at desc);
create index assessments_path_idx on public.assessments (path_id);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments (id) on delete cascade,
  position integer not null check (position >= 1),
  type text not null check (type in ('mcq', 'true_false', 'fill_blank', 'short_answer')),
  -- Shown to the learner: { stem, options? }.
  prompt jsonb not null,
  -- Hidden until answered: mcq { correct }, true_false { correct }, fill_blank { accepted[] },
  -- short_answer { modelAnswer, criteria[] }.
  answer_key jsonb not null,
  explanation text not null check (char_length(explanation) <= 4000),
  difficulty smallint not null default 2 check (difficulty between 1 and 3),
  constraint questions_position_key unique (assessment_id, position)
);

create table public.question_concepts (
  question_id uuid not null references public.questions (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  primary key (question_id, concept_id)
);
create index question_concepts_concept_idx on public.question_concepts (concept_id);

create table public.assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  assessment_id uuid not null references public.assessments (id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  -- Fraction of available points (0–1), set when the attempt completes.
  score numeric(4, 3) check (score is null or score between 0 and 1),
  correct_count integer check (correct_count is null or correct_count >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint assessment_attempts_completed check ((status = 'completed') = (completed_at is not null))
);
-- At most one open attempt per learner and assessment.
create unique index assessment_attempts_open_key on public.assessment_attempts (user_id, assessment_id) where status = 'in_progress';
create index assessment_attempts_assessment_idx on public.assessment_attempts (assessment_id, started_at desc);

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.assessment_attempts (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- What the learner answered: { choice } | { value } | { text }.
  answer jsonb not null,
  is_correct boolean not null,
  score numeric(4, 3) not null check (score between 0 and 1),
  grader text not null check (grader in ('auto', 'ai')),
  -- Feedback on this answer (AI grading); the question's explanation is shown alongside it.
  feedback text check (feedback is null or char_length(feedback) <= 2000),
  -- AI grading: [{ criterion, met }]
  rubric_results jsonb,
  model text,
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now(),
  constraint responses_attempt_question_key unique (attempt_id, question_id)
);
create index responses_user_idx on public.responses (user_id, created_at desc);
create index responses_question_idx on public.responses (question_id);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.assessments enable row level security;
alter table public.questions enable row level security;
alter table public.question_concepts enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.responses enable row level security;

create policy assessments_select_own on public.assessments for select to authenticated
  using (owner_id = (select auth.uid()));
grant select on public.assessments to authenticated;

create policy questions_select_own on public.questions for select to authenticated
  using (exists (select 1 from public.assessments a where a.id = assessment_id and a.owner_id = (select auth.uid())));
-- No answer_key or explanation: those are returned by the server once the question is answered.
grant select (id, assessment_id, position, type, prompt, difficulty) on public.questions to authenticated;

create policy question_concepts_select_own on public.question_concepts for select to authenticated
  using (exists (
    select 1 from public.questions q join public.assessments a on a.id = q.assessment_id
    where q.id = question_id and a.owner_id = (select auth.uid())
  ));
grant select on public.question_concepts to authenticated;

create policy assessment_attempts_select_own on public.assessment_attempts for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.assessment_attempts to authenticated;

create policy responses_select_own on public.responses for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.responses to authenticated;
