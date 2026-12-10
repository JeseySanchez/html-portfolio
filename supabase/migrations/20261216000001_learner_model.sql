-- Phase 2b / F9: the learner model: an append-only evidence log and the mastery estimate per concept.
-- See docs/DATABASE_SCHEMA.md §4, docs/AI_SYSTEM.md §6.2 and docs/DECISIONS.md D-029.
--
-- Both tables are written only by service code (asSystem), from graded work: a learner must not be
-- able to claim mastery through the public REST API. Learners read their own rows.

create table public.mastery_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  evidence_type text not null check (evidence_type in ('retrieval', 'assessment', 'application', 'explanation', 'transfer', 'tutor_signal')),
  -- 0 = failed, 1 = fully correct.
  outcome numeric(4, 3) not null check (outcome between 0 and 1),
  -- How much this item counts (type × difficulty × grader confidence × repetition).
  weight numeric(5, 3) not null check (weight > 0 and weight <= 5),
  -- Where it came from. Kept when the source is deleted (the estimate's audit trail), so no FK.
  source_type text not null check (source_type in ('response', 'card_review')),
  source_id uuid not null,
  -- The path it happened in, for context; cleared if the path is deleted.
  path_id uuid references public.learning_paths (id) on delete set null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint mastery_evidence_source_key unique (source_type, source_id, concept_id)
);
create index mastery_evidence_user_concept_idx on public.mastery_evidence (user_id, concept_id, occurred_at desc);

create table public.learner_concept_states (
  user_id uuid not null references auth.users (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  mastery numeric(4, 3) not null check (mastery between 0 and 1),
  -- How sure the estimate is (0 = no evidence, towards 1 = a lot of recent evidence).
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  -- 'unseen' and 'introduced' have no evidence; they are derived from lesson progress when read.
  state text not null check (state in ('practicing', 'proficient', 'mastered')),
  evidence_count integer not null check (evidence_count > 0),
  -- Bitmask of evidence types seen (see EVIDENCE_TYPE_BITS in the domain code).
  evidence_types smallint not null,
  first_evidence_at timestamptz not null,
  last_evidence_at timestamptz not null,
  -- Why the estimate is what it is, for the interface ("Proficient: … still needs …").
  explain jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, concept_id)
);
create index learner_concept_states_user_idx on public.learner_concept_states (user_id, state);

alter table public.mastery_evidence enable row level security;
alter table public.learner_concept_states enable row level security;

create policy mastery_evidence_select_own on public.mastery_evidence for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.mastery_evidence to authenticated;

create policy learner_concept_states_select_own on public.learner_concept_states for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.learner_concept_states to authenticated;
