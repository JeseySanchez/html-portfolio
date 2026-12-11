# AI System & Learning Intelligence Engine

> Status: **Phase 0 design** · Last updated: 2026-12-10

The intelligence of the product has two halves, and they're deliberately kept apart:

| Half | Nature | Where | Why it's kept apart |
|---|---|---|---|
| **Learning Intelligence Engine** | Deterministic, explainable algorithms over the learner model | `packages/core/domain` | Must be testable, auditable, cheap, and stable. A learner's mastery must never depend on how an LLM happened to phrase something. |
| **AI orchestration** | LLM calls: generation, tutoring, grading, retrieval | `packages/ai` | Swappable providers; validated outputs; cost control. |

The LLM **produces content and evidence**. The engine **decides** what that evidence means and what to do next.

---

## 1. Provider abstraction

```ts
// packages/ai/src/types.ts (sketch)
interface TextModel {
  generate<T>(req: StructuredRequest<T>): Promise<Result<T>>;          // JSON validated by Zod
  stream(req: ChatRequest): AsyncIterable<ChatEvent>;                  // tutor, lesson streaming
  groundedAnswer(req: GroundedRequest): Promise<GroundedAnswer>;        // citations (Phase 3)
}
interface EmbeddingModel { embed(texts: string[], kind: 'query'|'document'): Promise<number[][]>; dims: number }
interface SpeechModel { tts(...): Promise<Audio>; stt(...): Promise<Transcript> }   // Phase 6
```

- Adapters: `AnthropicTextModel` (official `@anthropic-ai/sdk`), `VoyageEmbeddingModel`; a
  `FakeTextModel` exists **only in tests** and is never wired in production (spec: no fake AI answers).
- **Model routing** is configuration (`ai.config.ts`): each *feature* names a model + effort, so
  models can change per feature without touching code.

### 1.1 Default routing (proposed; see DECISIONS.md, decision D-011 ⚠)

| Feature | Model | Effort | Mode |
|---|---|---|---|
| Curriculum generation | `claude-opus-5-5` | high | structured output, streaming, worker |
| Lesson generation | `claude-opus-5-5` | medium | streaming Markdown |
| Tutor chat | `claude-opus-5-5` | medium (low for quick follow-ups) | streaming |
| Assessment generation | `claude-opus-5-5` | medium | structured output |
| Short-answer grading | `claude-opus-5-5` | medium | structured output (score, rubric hits, feedback) |
| Flashcard generation | `claude-opus-5-5` | low | structured output |
| Tutor-signal classifier, titles, summaries | `claude-opus-5-5` | low | structured output, async |
| Source and query embeddings (R2, D-035) | Voyage `voyage-4`, 1024 dimensions | n/a | `source_embedding` (worker, batched) and `search_query_embedding` (per search); cost in the ledger |
| Course from a notebook (R5, D-040) | `claude-opus-5-5` | high (32k output) | worker job; the chosen sources whole as numbered passages in a cached context block; structured output: a curriculum whose lessons list their passages, one repair round (`notebook_course`) |
| Lesson of a course from a notebook (R5, D-040) | `claude-opus-5-5` | medium (16k output) | worker job, streamed; the lesson's own passages as `search_result` blocks with **citations enabled**, checked as in R3; extra explanation in a "Beyond your sources:" paragraph (`source_lesson`) |
| Flashcards from sources (R4b, D-038) | `claude-opus-5-5` | medium (12k output) | worker job; the chosen sources whole as numbered passages in a cached context block; structured output with a passage number and quote per card, each quote found in its passage (`source_cards`) |
| Quiz from sources (R4b, D-038) | `claude-opus-5-5` | medium (16k output) | worker job; as above, 10 questions, one repair round (`source_quiz`) |
| Study materials (R4a, D-037) | `claude-opus-5-5` | medium (16k output) | worker job, streamed; the chosen sources whole (≤ ~100k tokens) as `search_result` blocks with **citations enabled**, checked as in R3 (`study_material`) |
| Grounded research answers (R3, D-036) | `claude-opus-5-5` | medium (8k output) | streaming; passages as `search_result` blocks split into sentences, **citations enabled**, each citation checked against the passage before it is shown (`research_answer`) |

`claude-opus-5-5` is the default everywhere until there's evidence otherwise. Moving high-volume,
low-difficulty features (classifier, titles, flashcards) to a cheaper model such as
`claude-haiku-5-5` or `claude-sonnet-5-5` is a **cost decision for the owner**, and should be made
from measured quality (the eval sets in §10), not assumed in advance.

### 1.2 API usage rules (current Claude API)
- Thinking: Opus 5.5 always reasons adaptively; depth is set with `output_config.effort`
  (default `medium`, so set it explicitly per feature).
- **No assistant prefill and no forced `tool_choice`** on current models: JSON comes from
  `output_config.format` (structured outputs, via the SDK's parse helper), never from prefill tricks.
- **Structured outputs and citations can't be combined in one request.** Grounded answers
  are therefore prose with native citations; any structured extraction from sources is a second call
  that cites chunk IDs we supply (validated as described in §5).
- Streaming for anything long (lessons, curriculum, tutor). Large `max_tokens` only with streaming.
- Server-side refusal fallback enabled (`fallbacks: "default"` with the server-side-fallback beta),
  and every response checks `stop_reason` (`refusal`, `max_tokens`) before its content is used.
- **Prompt caching:** stable system prompt + tutor persona + lesson context go first, with a cache
  breakpoint; volatile content (the latest user turn, timestamps) goes after it. Hit rate is
  monitored through `usage.cache_read_input_tokens` in the `ai_requests` ledger.
- Bulk, non-urgent generation (e.g. pre-generating all lessons of an accepted path overnight) uses the
  **Message Batches API** (50% cost).
- The SDK's built-in retries are used; typed error classes are mapped to user-facing states.

## 2. Prompt registry

- Prompts live in `packages/ai/prompts/<feature>/vN.ts` as typed builders: `(input) => {system, messages, schema}`.
- Every AI output persisted in the DB stores `prompt_id@version` and `model`, so outputs can be
  regenerated, A/B tested, and audited.
- Prompts are reviewed like code; a prompt change requires its eval set (§10) to pass.

### 2.1 Assessment prompts (F10)
- `assessment@1` (`assessment_generation`): writes a question set from the lesson text (untrusted, in
  `<lesson>` tags), its objectives and concept keys; a fixed type mix per kind; avoids recent stems.
  Output is a flat structured schema validated and normalised in `domain/assessments.ts` (options are
  shuffled server-side, so the model's answer position carries no signal); one repair turn.
- `short-answer-grading@1` (`short_answer_grading`): judges the learner's answer (untrusted, in
  `<learner_answer>`) against the question's own criteria, one verdict per criterion plus short feedback.
  The score is computed in code from the verdicts, not taken from the model.

## 3. Context assembly ("context packets")

The tutor and generators never get raw database dumps. A `ContextBuilder` assembles a bounded,
ranked packet:

```
LearnerSnapshot  : level per active subject, goals, preferences (style, pace), age band
Position         : path → module → lesson → objective; what was just read
Gaps             : top-k concepts by (low mastery × relevance to the current objective)
Misconceptions   : active, for the concepts in scope
History          : last N turns verbatim + rolling summary of older turns + summaries of related past sessions
Sources (P3)     : retrieved chunks the user has permission to use, as document blocks
```

Each section has a token budget; truncation is by relevance, never mid-sentence. The packet is logged
(redacted) with the request so we can debug "why did the tutor say that".

## 4. Tutor design

**Built in F12 (D-026):** prompt `tutor@1` (`packages/ai/src/prompts/tutor.ts`): behaviour contract
(system, cached) + lesson context block (cached) + append-only history with a server-written mode
system turn before each learner message, and a cache breakpoint on the newest message. Four modes:
Explain simply, Socratic, Step by step, Real-world examples. The learner can attach selected lesson
text (`<quoted_passage>`, untrusted). Tools, the post-turn classifier and age-band rules are not built yet.
The plan below remains the target.

- System prompt = **behaviour contract** (spec §8) + mode instructions + safety rules for the age band.
- Modes are prompt fragments selected from a registry; in Socratic, Guided Practice, and Challenge
  modes the tutor is told to withhold final answers until the learner has attempted.
- The tutor gets **read-only tools** (server-validated): `get_lesson_section`, `search_my_notes`,
  `search_notebook` (P3), `create_practice_question` (returns a question for the UI to render). No tool
  can write learner state directly; evidence only comes from graded interactions and the async classifier.
- Post-turn classifier (async, low effort) outputs `{concept_id, signal: understanding|misconception|confusion, confidence, quote}`.
  Only *high-confidence* signals become `mastery_evidence` with `evidence_type='tutor_signal'` and a low weight.

## 5. Retrieval-augmented generation (Phase 3)

1. **Chunking:** structure-aware (headings, pages, paragraphs), target ~600 tokens, 10–15% overlap.
   Page and character offsets are kept.
2. **Indexing:** embeddings (`document` input type) in pgvector HNSW + Postgres full-text `tsvector`.
3. **Retrieval:** hybrid search, vector top-40 ∪ full-text top-40 → reciprocal rank fusion → top-k
   (default 12) → optional rerank (Voyage rerank, if adopted). Always filtered by `notebook_id` and,
   through RLS, by owner.
4. **Generation:** retrieved chunks are passed as `search_result`/`document` content blocks with
   citations enabled, each titled with a stable chunk key.
5. **Citation validation (never fabricate):**
   - Every returned citation must map to a chunk we sent in *this* request (by document index or key).
   - `cited_text` must appear in that chunk's stored text (normalized whitespace match).
   - Failures → the citation is dropped and the claim is shown as *unsupported*; the failure is logged.
6. **Claim tiers rendered in the UI:**
   - **Source-backed**: has ≥ 1 validated citation (shows the source chip, which opens the exact page/offset).
   - **General knowledge**: the model marks it as background knowledge (instructed to segment its answer).
   - **Uncertain**: the model flagged it, or a citation failed validation.

## 6. Learning Intelligence Engine algorithms (pure TS)

### 6.1 FSRS
- `ts-fsrs` behind `Scheduler` interface: `schedule(cardState, rating, now) → {nextState, log}`.
- Default parameters at launch, desired retention 0.90 (user adjustable 0.80–0.95).
- Per-user parameter optimization (P4) once a user has ≥ 1,000 reviews.
- `retrievability(state, now)` is reused by the mastery model for decay.
- **Built (F11, D-030):** `packages/core/src/domain/srs.ts` wraps ts-fsrs 5.4.2 (FSRS-6). Retention is fixed at 0.90 for now. AI cards come from the `flashcards` prompt (v1, feature `flashcard_generation`, low effort).

### 6.2 Mastery estimation (MVP version)
For each `(user, concept)`:

```
evidence e_i: outcome o_i ∈ [0,1], weight w_i (by evidence type × item difficulty × grader confidence),
              time t_i
recency factor r_i = 0.5^((now - t_i) / half_life)         // half_life default 60 days
estimate      m    = (α·prior + Σ r_i w_i o_i) / (α + Σ r_i w_i)   // Beta-style shrinkage, α = 2, prior = 0.3
certainty     c    = 1 - 1/(1 + Σ r_i w_i)
retention-adj m'   = m × R(now)   if the concept has a linked FSRS memory state, else m
```

Evidence weights (configurable per framework): assessment 1.0, retrieval (flashcard) 0.6,
application 1.2, explanation 1.0, transfer 1.5, tutor_signal 0.3. Lesson completion: **0**.

State machine:
- `unseen` → `introduced` (lesson opened) → `practicing` (any evidence) →
  `proficient` (m' ≥ 0.70 and c ≥ 0.5) →
  `mastered` (m' ≥ framework threshold [default 0.85], ≥ 2 distinct evidence types, and ≥ 1 successful
  retrieval ≥ 24 h after first exposure).
- Demotion happens when m' falls below the threshold (decay or failures); the UI then says "needs review", never "lost".
- Each update writes `explain` JSON (top contributing evidence, missing requirements) so the UI can say
  *"Proficient: strong quiz results; still needs a delayed recall check to count as mastered."*

Implemented in F9 (`domain/mastery.ts`, D-029): quiz answers are weighted by difficulty and grader, a quick
retake (same question within 24 h) counts × 0.25, and a correct quiz answer counts as a delayed recall.

This is deliberately simple and transparent for the MVP. P4 will evaluate Bayesian Knowledge Tracing
/ IRT-based estimates offline against the evidence log before any switch (recorded as a decision).

### 6.3 Gap detection
- **Direct gap:** state ∈ {practicing, proficient} with m' < 0.6 after ≥ 3 evidence items, or ≥ 2 failures in the last 5.
- **Prerequisite gap:** for an upcoming lesson's concepts, walk `prerequisite` edges (depth ≤ 3);
  any prerequisite with m' < 0.6 (or unseen and not marked known by the diagnostic) is a blocking gap.
- **Decay gap:** a mastered concept whose predicted retrievability < 0.75.
- **Misconception (P4):** the same wrong distractor or the same rubric failure ≥ 2 times, clustered by the classifier.

**As built (F14, D-031):** computed on read from evidence re-estimated for today. A concept only read
about doesn't block; an entry prerequisite with no evidence is assumed known (no diagnostic yet).

### 6.4 Next Best Action
Candidate generators produce actions; a scorer ranks them; the top 1 is "Your Next Move" and the next 3 are alternatives.

```
score = Σ_k w_k · f_k(action, learner)
features: goal_alignment, gap_severity, blocking_factor (does it unblock the next lesson?),
          due_pressure (overdue reviews), momentum (continue an in-progress lesson),
          time_fit (fits the typical session length), novelty_balance, deadline_pressure, fatigue
          (recent failure streak → prefer review over new material)
```

| Action | Typical trigger |
|---|---|
| Continue next lesson | No blocking gaps, momentum |
| Review due cards | Due count ≥ threshold or overdue |
| Remediate concept | Direct gap on an in-scope concept |
| Revisit prerequisite | Prerequisite gap blocks the next lesson |
| Take module assessment | All module lessons done, no assessment evidence yet |
| Diagnostic | New path with no placement and level > 0 |
| Explore advanced topic (P4) | All path concepts proficient+, ahead of schedule |
| Start project (P5) | Competency at proficient, project available |

Each action carries a reason template filled from its top features, e.g. *"Review 'for loops' first:
you missed 3 of the last 4 loop questions, and the next lesson (while loops) builds on it."*
Recommendations are logged with their features (`recommendations` table) so weights can be tuned offline.

**As built (F14, D-031):** five kinds (no diagnostic, explore or project yet), hand-set weights
`nba-v1`, reasons are templates over the learner's data (no AI call). Fatigue is activity volume in
the last 24 h rather than a failure streak.

## 7. Structured outputs and validation
- Every generator has a Zod schema → JSON Schema for `output_config.format`.
- After parsing: **domain validation** (DAG check, objective coverage, MCQ has exactly one correct option
  unless multi-select, distractors are distinct, cloze has ≥ 1 deletion, difficulty within bounds).
- One repair round-trip with the validation errors; on a second failure the job fails and the user sees an error.

## 8. AI safety & security
- **Prompt injection from sources:** source text is only ever placed in document/search-result blocks,
  never concatenated into system instructions; the system prompt states that document content is data.
  Tools available during source-grounded calls are read-only and scoped to the same notebook. The model
  never sees service credentials or other users' data, and every tool call is authorized server-side
  with the requesting user's identity.
- **Output rendering:** Markdown rendered without raw HTML; links get `rel="noopener nofollow ugc"`;
  Mermaid runs in strict security mode; no execution of AI-produced code in the MVP.
- **Moderation:** user free-text inputs (topics, tutor messages) go through a cheap classification
  check for clearly harmful requests; the tutor system prompt contains age-band rules. Adults only in the MVP.
- **Rate limits & quotas:** per user and per feature (token bucket + monthly credit budget); hitting a
  limit gives an explicit UI state, not a silent failure.
- **Privacy:** no user data used for training (Anthropic API default); prompts logged with PII
  redaction; the ledger stores metadata, not content, beyond 30 days.
- **Honesty:** generated content is labelled "AI-generated"; users can report errors, which flags
  the lesson version for review.

## 9. Cost model (to validate in Phase 2)
Rough per-unit token estimates (input/output) for budgeting; the real numbers come from the `ai_requests` ledger.

| Unit | ~Input | ~Output |
|---|---|---|
| Curriculum generation | 3k | 6k |
| Lesson (generated on first open or written ahead while the previous one is read (D-039), reused; prompt `lesson@1`, ~110 words per planned minute) | 1.5k | 2–5k |
| Tutor turn (with cache) | 6k (mostly cached) | 500 |
| Quiz (10 items) | 3k | 3k |
| Short-answer grade | 1.5k | 300 |

At Opus 5.5 list prices ($4 / $20 per MTok input/output, cache reads $0.20), the dominant
cost is **tutor turns**. Levers in order: prompt caching, rolling summaries, lower effort on simple
turns, then (owner's choice) cheaper models for specific features, backed by evals.

## 10. Evaluation
- `packages/ai/evals/`: fixture inputs per feature with graded criteria (schema validity, DAG validity,
  pedagogy rubric judged by a model + spot human review, citation validity rate = 100%).
- Run in CI on prompt changes (small sample) and nightly (full set); results stored for comparison.
- Engine algorithms: property-based tests (fast-check) for FSRS invariants, mastery monotonicity
  (more correct evidence never lowers m), gap detection on synthetic graphs, NBA ranking snapshots.
