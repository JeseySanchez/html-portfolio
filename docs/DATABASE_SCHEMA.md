# Database Schema

> Status: Phase 1 tables (§1, §9) and the Phase 2A curriculum tables (`concepts`, `concept_edges`,
> `learning_paths`, `path_prerequisites`, `modules`, `lessons`, `learning_objectives`, `objective_concepts`,
> `enrollments`, `generation_jobs`) and the F8 lesson tables (`lesson_versions`, `lesson_progress`) are migrated; the rest is design. Extensions: `pgcrypto`, `citext` now;
> `vector` (pgvector) and `pg_trgm` when first needed. No `pgmq` (D-021).
> Last updated: 2026-12-10

Conventions
- Primary keys `uuid default gen_random_uuid()`; timestamps `timestamptz`; `created_at`, `updated_at` (trigger).
- Every user-owned table has `user_id uuid not null references auth.users on delete cascade`
  (or reaches one through its parent), **RLS enabled**, and an index on `user_id`.
- Enums are Postgres enums where the set is stable and `text + check` where it will grow.
- JSONB only for genuinely variable payloads (question bodies, AI output, settings), never to dodge modelling.
- `MVP` marks tables created in Phases 1–2 plus the minimal engine. Others are added in their phase.

---

## 1. Identity, profiles, roles

| Table | Key columns | Notes |
|---|---|---|
| `profiles` MVP | `user_id PK→auth.users`, `display_name`, `avatar_path`, `age_band` (`adult`\|`teen`\|`child`), `locale`, `timezone`, `onboarded_at` | Created by trigger on signup. |
| `learning_preferences` MVP | `user_id PK`, `explanation_style`, `weekly_minutes_target`, `session_length_min`, `gamification_enabled bool`, `reduced_motion`, `font_scale`, `dashboard_layout jsonb`, `desired_retention numeric default 0.9`, `reading_font` (`serif`,`sans`), `reading_width` (`narrow`,`standard`,`wide`), `reading_spacing` (`standard`,`relaxed`) | |
| `learning_goals` MVP | `id`, `user_id`, `title`, `description`, `target_level smallint 0–5`, `deadline date`, `status` | Drives curriculum and Next Move. |
| `organizations` | `id`, `name`, `kind` (`school`,`company`,`family`) | Created early, used in P6. |
| `memberships` | `org_id`, `user_id`, `role` (`learner`,`educator`,`guardian`,`group_admin`,`org_admin`) | Unique `(org_id,user_id,role)`. |
| `guardian_links` | `guardian_id`, `learner_id`, `consent_status`, `consented_at` | P6 / minors. |

## 2. Catalogue & curriculum

| Table | Key columns | Notes |
|---|---|---|
| `subjects` MVP | `id`, `slug unique`, `name`, `parent_id→subjects`, `description`, `icon` | Data-driven taxonomy. |
| `competency_frameworks` MVP | `id`, `subject_id`, `name`, `level_descriptors jsonb` (levels 0–5 with descriptors and evidence requirements), `mastery_threshold numeric`, `min_evidence_types smallint` | Per-domain definition of "professional". |
| `concepts` MVP | `id`, `subject_id`, `slug`, `name`, `summary`, `difficulty smallint`, `embedding vector(d)` | Global, shared catalogue; de-duplicated by `(subject_id, slug)` + embedding similarity. |
| `concept_edges` MVP | `from_concept_id`, `to_concept_id`, `kind` (`prerequisite`,`related`,`part_of`,`applies_to`), `weight` | Knowledge graph edges. App-level DAG check for `prerequisite`. Phase 2A: shared, append-only, first definition wins (D-022); `embedding` column not added yet. |
| `competencies` | `id`, `framework_id`, `name`, `level smallint`, `description`, `rubric jsonb` | Groups concepts into demonstrable skills (P4/P5). |
| `competency_concepts` | `competency_id`, `concept_id`, `weight` | |
| `learning_paths` MVP | `id`, `owner_id` (null = public template), `subject_id`, `goal_id`, `title`, `description`, `level_from`, `level_to`, `difficulty`, `status` (`draft`,`active`,`archived`), `origin` (`template`,`ai`,`custom`,`notebook`), `notebook_id?` (✅ R5: the notebook a course was made from; set null when it is deleted), `generation_job_id` | `origin` is planned; a path from a notebook is recognised by `notebook_id` (D-040). |
| `path_prerequisites` MVP | `path_id`, `concept_id` | Entry prerequisites. |
| `modules` MVP | `id`, `path_id`, `position`, `title`, `summary`, `milestone bool` | Positions unique per path (deferrable, so swaps work). |
| `lessons` MVP | `id`, `module_id`, `path_id`, `position`, `title`, `est_minutes`, `kind` (`lesson`,`exercise`,`review`) | `path_id` is denormalised with a composite FK `(module_id, path_id)` so RLS checks one join. Structure editable only while the path is a draft (D-023). |
| `lesson_versions` MVP | `id`, `lesson_id`, `path_id`, `version`, `status` (`generating`,`ready`,`failed`), `content_md`, `adjustment` (`simpler`,`deeper`,`more_examples`,`fresh`), `generated_by` (`ai`,`human`), `prompt_id`, `prompt_version`, `model`, `generation_job_id unique`, `created_at`, `completed_at` | Partial text while `generating` (D-024); a trigger makes `ready` versions immutable; `lessons.current_version_id` points at the one shown. Read via the path; written only by the worker. `content_meta` deferred until media exists. |
| `learning_objectives` MVP | `id`, `lesson_id`, `statement`, `bloom_level` | |
| `objective_concepts` MVP | `objective_id`, `concept_id` | |
| `enrollments` MVP | `id`, `user_id`, `path_id`, `status`, `started_at`, `target_date`, `schedule jsonb` | |
| `lesson_progress` MVP | PK `(user_id, lesson_id)`, `path_id`, `status` (`in_progress`,`completed`; no row = not started), `last_position numeric 0–1` (scroll share), `time_spent_sec`, `started_at`, `completed_at` | **Completion is not mastery.** Own rows only, for lessons in a visible path. |
| `bookmarks` (F13) | `id`, `user_id`, `lesson_id`, `path_id`, `section_id?` (heading id, `^[a-z0-9-]{1,120}$`), `section_title?`, `created_at`, `updated_at` | One per lesson (`unique (user_id, lesson_id)`); it remembers the section being read. Learner-written (RLS: own rows, lessons they can read). Max 2,000 per learner. |
| `notes` (F13) | `id`, `user_id`, `lesson_id`, `path_id`, `body` (Markdown, 1–20,000 chars), `quote?` (selected lesson text, ≤1,000), `section_id?`, `section_title?`, `created_at`, `updated_at` | Learner-written; after writing only `body` can change. Max 200 per lesson (service), 5,000 per learner (trigger). Free notes, notebook notes and concept links arrive with the Research Lab (D-028). |

## 3. Assessment

Built in F10 (migration `20261214000001_assessments.sql`, D-027).

| Table | Key columns | Notes |
|---|---|---|
| `assessments` | `id`, `owner_id`, `path_id`, `module_id`, `lesson_id?`, `kind` (`lesson_quiz` needs a lesson, `module_test` none), `title`, `question_count` (1–30), `generation_job_id` unique, `prompt_id`/`prompt_version`, `model` | One row per question set. Learner: select own. |
| `questions` | `id`, `assessment_id`, `position`, `type` (`mcq`,`true_false`,`fill_blank`,`short_answer`), `prompt jsonb` (stem, options), `answer_key jsonb`, `explanation`, `difficulty` 1–3; R4b passage columns (below) | Learner column grant excludes `answer_key`, `explanation` and the passage columns (shown after answering). |
| `question_concepts` | `question_id`, `concept_id` | Concepts the question tests (from lesson objectives). |
| `assessment_attempts` | `id`, `user_id`, `assessment_id`, `status` (`in_progress`,`completed`), `score numeric(4,3)`, `correct_count`, `started_at`, `completed_at` | At most one open attempt per learner and set (partial unique index). |
| `responses` | `id`, `attempt_id`, `question_id` (unique together), `answer jsonb`, `is_correct`, `score`, `grader` (`auto`,`ai`), `feedback`, `rubric_results jsonb`, `model`, `latency_ms` | Written once by the server. |

Later types (long form, scenario, coding, oral), confidence ratings and timed exams are deferred (D-027).

## 4. Learner model (Learning Intelligence Engine)

| Table | Key columns | Notes |
|---|---|---|
| `mastery_evidence` (F9) | `id`, `user_id`, `concept_id`, `evidence_type` (`retrieval`,`assessment`,`application`,`explanation`,`transfer`,`tutor_signal`), `outcome numeric 0–1`, `weight numeric`, `source_type` (`response`,`card_review`), `source_id`, `path_id?`, `occurred_at` | Append-only; the full audit trail behind every estimate. Unique per (source, concept). Server-written; learners read own rows (D-029). |
| `learner_concept_states` (F9) | `user_id`, `concept_id` (PK pair), `mastery numeric 0–1`, `confidence numeric`, `state` (`practicing`,`proficient`,`mastered`), `evidence_count`, `evidence_types smallint` (bitmask), `first_evidence_at`, `last_evidence_at`, `explain jsonb` (summary, missing, recent, needsReview) | Materialized by the pure domain function after each new evidence. `unseen`/`introduced` are derived from lesson progress, not stored. Memory fields arrive with F11. |
| `misconceptions` | `id`, `user_id`, `concept_id`, `description`, `occurrences`, `first_seen`, `last_seen`, `resolved_at` | P4: recurring-error detection. |
| `recommendations` (F14) | `id`, `user_id`, `path_id`, `batch_id`, `rank 0–3`, `action_kind` (`continue_lesson`,`review_cards`,`remediate_concept`,`revisit_prerequisite`,`take_module_test`), `target_id` (lesson, path, concept or module; no FK), `score`, `features jsonb`, `reason`, `model_version`, `created_at` | One row per action shown; a batch is one ranked set (rank 0 = the next move). Logged only when the set changes or after 12 h. Server-written; learners read own rows; exported (D-031). `acted_at`/`dismissed_at` not added yet. |
| `study_days` (F15) | `user_id`, `day date` (learner's time zone) (PK pair), `reading_seconds`, `review_seconds`, `assessment_seconds`, `reviews`, `answers`, `lessons_completed` | Per-day rollup for Home's week and streak. Server-written from reading, reviews, answers and finished lessons; learners read own rows; exported (D-032). Replaces the MVP need for the two tables below. |
| `learning_sessions` (later) | `id`, `user_id`, `started_at`, `ended_at`, `surface`, `active_seconds` | Study time and consistency. |
| `learning_events` (later) | `id bigserial`, `user_id`, `type`, `payload jsonb`, `occurred_at` | Analytics stream; monthly partitioning later. |
| `learner_daily_stats` | `user_id`, `day`, `minutes`, `reviews`, `correct`, `new_concepts`, `mastered_concepts` | P4 rollups. |

## 5. Flashcards & spaced repetition

Built in F11 (migration `20261217000001_flashcards.sql`, D-030). MVP: a path is the deck.

| Table | Key columns | Notes |
|---|---|---|
| `flashcards` | `id`, `user_id`, `lesson_id`, `path_id` (FK to the lesson), `type` (`basic`,`cloze`), `front`, `back`, `origin` (`ai`,`manual`), `generation_job_id?`, `suspended`, timestamps | Learner-writable through RLS (own rows, readable lessons, always `manual`); grants: insert text columns, update `front`, `back`, `suspended`. Cap 10 000 per learner (trigger). |
| `flashcard_concepts` | `card_id`, `concept_id` (PK both) | Server-written; AI cards only. |
| `card_schedules` | `card_id PK`, `user_id`, `state smallint` (0 new, 1 learning, 2 review, 3 relearning), `due_at`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `learning_steps`, `reps`, `lapses`, `last_review_at`, `version` | Created by trigger with each card; server-written; `version` for optimistic concurrency. Index `(user_id, due_at)`. |
| `card_reviews` | `id`, `user_id`, `card_id`, `path_id`, `rating 1–4`, `state_before`, `due_before`, `stability_after`, `difficulty_after`, `elapsed_days`, `scheduled_days`, `duration_ms`, `reviewed_at` | Append-only, server-written; the data a future per-learner optimiser trains on. |
| `decks`, `fsrs_parameters` | | Later: free-standing decks, per-user weights (P4). |

**R4b (migration `20261224000001_source_practice.sql`, D-038): cards and quizzes from a notebook's sources.** `flashcards` gains `notebook_id?` (cascade); `lesson_id`/`path_id` become nullable and `flashcards_scope` requires exactly one of a lesson (with its path) or a notebook. `assessments` gains `notebook_id?` and the kind `source_quiz`; `path_id`/`module_id` become nullable (`assessments_notebook_scope`). `card_reviews.path_id` is nullable. Notebook cards and questions carry a passage, all set together (`flashcards_passage`, `questions_passage`): `source_id?` and `chunk_id?` (set null when removed), `source_title` (1–300), `page_start?`, `page_end?`, `char_start`, `char_end` (> start), `quote` (1–1000). Exported. Reviews of notebook cards write no mastery evidence.

## 6. Research Lab (Phase 3)

| Table | Key columns | Notes |
|---|---|---|
| `notebooks` ✅ R1 | `id`, `user_id`, `title` (≤ 120), `description?` (≤ 1000), timestamps | Learners read own rows; written by services (D-034). Icon, cover, tags and collections arrive in R6. |
| `collections` | `id`, `user_id`, `name` | |
| `sources` ✅ R1 | `id`, `notebook_id`, `user_id`, `kind` (`pdf`,`docx`,`txt`,`md`,`text`; `url`, `audio` later), `title`, `file_name?`, `storage_path` (`<user_id>/<source_id>` in the private `sources` bucket), `bytes` (≤ 25 MB), `sha256?`, `status` (`uploading`,`pending`,`processing`,`ready`,`failed`), `error?`, `meta jsonb` (pages, emptyPages, words, chars, chunks, parts, chunking version, documentTitle), `ready_at` | Unique `(notebook_id, sha256)` where set. Learners read own rows; written by services and the ingest job (D-034). |
| `source_texts` ✅ R1 | `source_id` (PK), `user_id`, `text` (normalised), `parts jsonb` ([{start, end, page?, title?}]: what the reader shows at a time), `outline jsonb` ([{title, level, start}]) | Chunk offsets point into `text`. Exported in full. |
| `document_chunks` ✅ R1, R2 | `id`, `source_id`, `notebook_id` (R2), `user_id`, `ordinal`, `text` (≤ 8000), `token_count` (estimate), `page_start?`, `page_end?`, `heading_path text[]`, `char_start`, `char_end`; R2: `tsv tsvector` (generated, English), `embedding extensions.vector(1024)?`, `embedding_model?` | Unique `(source_id, ordinal)`. `text` equals the slice of `source_texts.text` at the offsets. R2: GIN on `tsv`, `(notebook_id, source_id, ordinal)`; vectors are compared exactly within a notebook, so no HNSW index until search spans notebooks (D-035). Export keeps offsets only, not vectors. |
| `conversations` ✅ F12 | `id`, `user_id`, `kind` (`tutor`; `research`, `mentor` later), `context_type` (`lesson`), `lesson_id`, `path_id`, `title?`, timestamps | One per `(user_id, lesson_id)`. Written by services only; learners can select and delete their own (D-026). Rolling `summary` deferred. |
| `messages` ✅ F12 | `id`, `conversation_id`, `user_id`, `role` (`user`,`assistant`), `content text` (Markdown, ≤ 40k), `mode`, `quote?` (selected lesson text, user only), `status` (`streaming`,`complete`,`stopped`,`failed`), `model`, `prompt_id`, `prompt_version`, `input_tokens`, `output_tokens`, `feedback smallint?` (±1, assistant only), `created_at` (`clock_timestamp()`) | Learners can select their own and update only `feedback` on finished answers. Plain Markdown instead of content blocks until citations arrive (Phase 3). |
| `research_messages` ✅ R3 | `id`, `notebook_id`, `user_id`, `role`, `content` (Markdown with `[[n]]` markers, ≤ 40k), `mode` (`ask`,`summarise`,`compare`,`contradictions`,`concepts`), `status` (`streaming`,`complete`,`stopped`,`failed`), `passage_count?`, `dropped_citations?`, `model`, `prompt_id`, `prompt_version`, `input_tokens`, `output_tokens`, `feedback?` (±1, assistant only), `created_at` (`clock_timestamp()`) | One conversation per notebook (deleted with it). Learners select and delete their own and update only `feedback`; written by services (D-036). Exported. |
| `research_citations` ✅ R3 | `id`, `message_id`, `user_id`, `ordinal` (1–200, unique per message), `source_id?`, `chunk_id?` (set null when the source goes), `source_title`, `page_start?`, `page_end?`, `char_start`, `char_end` (into `source_texts.text`), `quote` (≤ 4000) | Only citations that passed the check are stored (D-036). Learners select their own. Exported with their message. Study-material citations (R4) will reuse the shape. |
| `study_materials` ✅ R4a | `id`, `notebook_id`, `user_id`, `kind` (`summary`,`study_guide`,`glossary`,`outline`,`comparison`,`revision_sheet`,`discussion`,`mind_map`), `title` (≤ 200), `focus?` (≤ 500), `status` (`pending`,`ready`), `content` (Markdown with `[[n]]` markers, ≤ 200k), `source_ids uuid[]`, `input_chars?`, `dropped_citations?`, `edited`, `model`, `prompt_id`, `prompt_version`, `input_tokens`, `output_tokens`, timestamps | Written by the `material.generate` job (its `target_id`); learners select and delete their own and update only `title`, `content`, `edited`, `updated_at` once ready (D-037). Exported. Replaces the planned `study_artifacts`; audio (P6) will get its own table. |
| `study_material_citations` ✅ R4a | Same columns as `research_citations`, with `material_id` (ordinal 1–1000) | Only checked citations are stored. Learners select their own. Exported with their material. |
| `lesson_passages` ✅ R5 | `lesson_id`, `path_id`, `chunk_id` (cascade with the chunk), `position` (1–40); PK `(lesson_id, chunk_id)` | The passages a lesson of a course from a notebook is written from, chosen by the course design (D-040). Learners read them through their path. Exported. |
| `lesson_citations` ✅ R5 | `id`, `version_id` (lesson version), `path_id`, `ordinal` (1–1000, unique per version), `source_id?`, `chunk_id?` (set null when the source goes), `source_title`, `page_start?`, `page_end?`, `char_start`, `char_end`, `quote` (≤ 4000) | Only checked citations are stored. Read through the path. Exported with their lesson version. |
| `audio_assets` | `id`, `artifact_id`, `storage_path`, `duration_sec`, `transcript jsonb` (segments with timestamps) | P6. |
| `media_progress` | `user_id`, `asset_id`, `position_sec`, `speed`, `bookmarks jsonb` | |

## 7. Mastery Studio (Phase 5)

| Table | Key columns |
|---|---|
| `projects` | `id`, `owner_id`, `competency_id`, `type`, `title`, `objectives jsonb`, `instructions_md`, `materials jsonb`, `rubric jsonb`, `difficulty`, `generated_by` |
| `project_milestones` | `id`, `project_id`, `position`, `title`, `criteria` |
| `project_enrollments` | `id`, `user_id`, `project_id`, `status`, `started_at` |
| `submissions` | `id`, `enrollment_id`, `milestone_id?`, `content jsonb`, `files text[]`, `submitted_at` |
| `evaluations` | `id`, `submission_id`, `evaluator` (`ai`,`peer`,`educator`), `rubric_scores jsonb`, `feedback_md`, `competency_level_awarded` |
| `portfolios` / `portfolio_items` | `user_id`, `slug`, `is_public`, items → submissions, `published_at` |

## 8. Gamification & community (Phases 4/6)

| Table | Key columns |
|---|---|
| `achievements` | `id`, `code`, `name`, `criteria jsonb` |
| `user_achievements` | `user_id`, `achievement_id`, `earned_at`, `evidence jsonb` |
| `xp_ledger` | `id`, `user_id`, `amount`, `reason`, `source_type`, `source_id` (only demonstrated progress) |
| `study_groups`, `group_members`, `shared_resources`, `discussion_threads`, `discussion_posts`, `peer_reviews` | P6 |

## 9. Platform / operations

| Table | Purpose |
|---|---|
| `generation_jobs` MVP | Job queue **and** user-visible status of async AI work (D-021): `kind`, `payload`, `target_id` (the object the job is about, e.g. a lesson), `status` (`queued`,`running`,`succeeded`,`failed`,`cancelled`), `progress`, `stage`, `attempts`/`max_attempts`, `run_after`, `locked_by`/`locked_at`, `idempotency_key`, `result_ref`, `error_message` (shown to the learner), `last_error` (internal). Learners can read only the status columns. |
| `ai_requests` MVP | Ledger: `user_id`, `feature`, `model`, `prompt_id@version`, tokens in/out/cache, `cost_usd`, `latency_ms`, `stop_reason`, `error`. |
| `usage_quotas` MVP | `user_id`, `period`, `ai_credits_used`, `limit`. |
| `rate_limit_buckets` MVP | Token bucket per `(user_id, action)`. |
| `data_requests` MVP | Export/deletion requests and their status. |
| `audit_log` | Security-relevant actions (role changes, publishing, deletions). |

---

## Row-level security model

```sql
-- Pattern A: user-owned rows
create policy "own rows" on public.flashcards
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Pattern B: child rows reached through a parent (e.g. modules → learning_paths)
create policy "via path" on public.modules for select using (
  exists (select 1 from learning_paths p
          where p.id = modules.path_id
            and (p.owner_id = auth.uid() or p.owner_id is null)));

-- Pattern C: shared catalogue (subjects, concepts, public templates): read for authenticated users,
-- write only via service role.

-- Pattern D (P6): org/group access through memberships via a SECURITY DEFINER helper
--   is_member(org_id, role[]) with a fixed search_path.
```

- `learner_concept_states`, `mastery_evidence`, `recommendations`, and `ai_requests` are **read-only to the
  user** (select policy only); writes come from services running with the service role after authorization.
  This stops a learner from setting their own mastery by calling the REST API directly.
- RLS tests (in `supabase/tests`) assert for every table that user B cannot select, insert, update,
  or delete user A's rows.

## Key indexes
- `card_schedules (user_id, due_at)`; `learner_concept_states (user_id, state)`; `(user_id, next_review_at)`.
- `mastery_evidence (user_id, concept_id, occurred_at desc)`.
- `document_chunks`: `gin(tsv)`, `(notebook_id, source_id, ordinal)`, `(source_id, ordinal)`; `hnsw (embedding vector_cosine_ops)` once search spans notebooks (D-035).
- `concepts using hnsw (embedding vector_cosine_ops)` for de-duplication.
- `learning_events (user_id, occurred_at desc)`; `messages (conversation_id, created_at)`.

## Migration policy
- Forward-only SQL migrations in `supabase/migrations`, named `YYYYMMDDHHMMSS_description.sql`.
- Each migration ships with its RLS policies and tests in the same PR.
- Kysely types are hand-written (`packages/db/src/schema.ts`, D-017); `table-columns.ts` plus a DB test check them against the migrated schema, so drift fails CI.
- DB tests run migrations on plain Postgres with a test-only auth shim (D-018): `TEST_DATABASE_URL=postgres://… pnpm test:db`.
