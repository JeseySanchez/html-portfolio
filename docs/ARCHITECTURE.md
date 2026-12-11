# Architecture

> Status: **Phase 0 proposal: awaiting owner approval of the items marked ⚠ in DECISIONS.md**
> Last updated: 2026-12-10

## 1. Goals that drive the architecture

1. **One learner model, many surfaces.** All six environments read and write the same learner
   state through one service layer, never through ad-hoc queries.
2. **Domain logic is pure and testable.** FSRS, mastery estimation, gap detection, and next-best-action
   are plain TypeScript with no I/O, so they can be unit-tested exhaustively.
3. **The AI provider is swappable.** The learning domain never imports an AI SDK; it depends on
   interfaces in `packages/ai`.
4. **Heavy work runs off the request path.** Document ingestion, embeddings, curriculum generation,
   and audio go through a durable job queue.
5. **Isolation by default.** Postgres row-level security protects every user-owned row, even if
   application code has a bug.
6. **Few moving parts.** Every added service has to justify its operational cost.

## 2. System overview

```
┌──────────────────────────── Browser ─────────────────────────────┐
│ Next.js React UI  (Server Components + client islands)           │
│ design system: packages/ui                                       │
└───────────────▲─────────────────────────────┬────────────────────┘
                │ RSC / Server Actions / SSE   │
┌───────────────┴─────────────────────────────▼────────────────────┐
│ apps/web: Next.js App Router (Node runtime)                      │
│  ├─ route handlers & server actions  (thin: validate → service)  │
│  └─ application services  (packages/core/services)               │
│        ├─ Learning Intelligence Engine  (packages/core/domain)   │
│        ├─ AI orchestration              (packages/ai)            │
│        └─ data access (repositories)    (packages/db)            │
└───────┬──────────────────────┬───────────────────────┬───────────┘
        │ SQL (RLS as user)    │ enqueue (jobs table)   │ HTTPS
┌───────▼──────────────────────▼─────────┐   ┌─────────▼──────────┐
│ Supabase                               │   │ AI providers       │
│  Postgres 15+ · pgvector · RLS         │   │  Anthropic Claude  │
│  Auth · Storage (sources, media)       │   │  Embeddings (TBD⚠) │
└───────▲────────────────────────────────┘   │  TTS/STT (P6)      │
        │ dequeue / write results           └─────────▲──────────┘
┌───────┴─────────────────────────────────────────────────┴────────┐
│ apps/worker: long-running Node process                          │
│  ingestion · chunking · embeddings · curriculum/lesson gen ·    │
│  study-material gen · nightly learner-model maintenance         │
└──────────────────────────────────────────────────────────────────┘
```

## 3. Technology choices (with justification)

| Concern | Choice | Why | Rejected alternatives |
|---|---|---|---|
| Language | **TypeScript (strict)** everywhere | One language for UI, services, worker, and domain; shared types. | Python backend (splits the stack; only needed if we later do heavy ML). |
| Web framework | **Next.js (App Router)** | SSR/RSC for fast dashboards, server actions, streaming responses, large ecosystem. | Remix (smaller ecosystem), separate SPA + API (more surface area). |
| Styling | **Tailwind CSS v4 + CSS-variable tokens** | Tokens drive light/dark; utility classes keep components consistent. | CSS-in-JS (runtime cost with RSC). |
| Components | **Radix primitives + own components (shadcn-style, code we own)** | Accessible behaviour without a visual opinion; we own the look. | MUI/Chakra (generic look, heavy). |
| Motion | **Framer Motion** (`motion`) for meaningful transitions only | Respects reduced-motion; small usage surface. | n/a |
| Database | **PostgreSQL via Supabase** | Relational integrity for a highly relational domain; RLS; pgvector keeps vectors next to the data, so there's no second datastore. | Separate vector DB (Pinecone etc.): extra service, sync problems, cost. |
| Auth | **Supabase Auth** | Integrates with RLS (`auth.uid()`), magic link + OAuth, supports MFA later. | Auth.js/Clerk (RLS integration is manual or adds cost). |
| File storage | **Supabase Storage** (private buckets, signed URLs) | Same RLS model; no extra vendor. | S3 directly (fine later; abstracted behind a `BlobStore` interface). |
| Data access | **SQL migrations (Supabase CLI) as source of truth + Kysely typed query builder** with types generated from the DB | RLS policies, triggers, and pgvector need real SQL anyway; Kysely gives type safety without a second schema DSL. User-scoped queries run with the user's JWT claims set, so RLS applies. | Prisma (weak RLS/pgvector story), Drizzle (a second schema definition that drifts from SQL policies). |
| Background jobs | **`generation_jobs` table (SKIP LOCKED + LISTEN/NOTIFY) + `apps/worker`** (D-021) | Durable queue inside the existing Postgres: transactional enqueue, no new vendor, runs on plain Postgres in CI. | Inngest / Trigger.dev (nice DX, extra vendor & cost); BullMQ (needs Redis). |
| LLM | **Anthropic Claude** via `@anthropic-ai/sdk`, behind `packages/ai` interfaces | Strong reasoning and teaching quality, native citations for grounded answers, structured outputs. | n/a (provider abstraction keeps the door open). |
| Embeddings | **Voyage AI** (Anthropic's recommended partner) ⚠ | Anthropic has no embeddings API; Voyage has strong retrieval quality, and its dimension is set in config. | OpenAI embeddings (also viable), self-hosted model (ops burden). |
| Spaced repetition | **FSRS via `ts-fsrs`** (MIT) wrapped in our own interface | Validated algorithm and well-maintained implementation; we own the wrapper and the persistence. | SM-2 (worse retention efficiency); writing FSRS from scratch (risk). |
| Markdown/math/code | `react-markdown` + `remark-math`/`rehype-katex` + `shiki` | Safe rendering (no raw HTML), KaTeX for math. | MDX (runtime code execution from AI output: unsafe). |
| Diagrams | Mermaid (rendered client-side, sandboxed) | AI can produce diagrams as text; editable. | n/a |
| Charts | Visx or Recharts (decide in P4) | n/a | n/a |
| Validation | **Zod** at every boundary (forms, actions, AI output, job payloads) | One schema library for runtime validation and types. | n/a |
| Testing | **Vitest** (unit/integration), **Playwright** (e2e), pgTAP or SQL tests for RLS | Fast; the RLS tests prove isolation. | Jest (slower, ESM friction). |
| Monorepo | **pnpm workspaces** (no Turborepo until build times demand it) | Enforces layer boundaries with package dependencies; minimal tooling. | Single package (boundaries erode), Nx/Turbo (premature). |
| Hosting | Vercel (web) + Supabase Cloud + a small container host for the worker (Fly.io/Railway/Render) ⚠ | Low ops overhead for a small team. | Self-hosted k8s (premature). |
| Observability | Sentry (errors) + structured JSON logs + `ai_requests` ledger table | Cheap and enough until scale. | Full APM (later). |

## 4. Repository layout

```
/
├─ apps/
│  ├─ web/                 Next.js app (UI, route handlers, server actions)
│  │  └─ src/app/(auth) (app)/home academy lab library studio analytics settings
│  └─ worker/              (Phase 2) queue consumer; registers job handlers from packages/core/jobs
├─ packages/
│  ├─ core/
│  │  ├─ domain/           PURE: fsrs/, mastery/, gaps/, next-action/, curriculum/ types & rules
│  │  ├─ services/         application services (use cases); orchestrate domain + db + ai
│  │  └─ jobs/             job definitions & handlers (payload Zod schemas)
│  ├─ ai/                  provider interfaces, Anthropic + Voyage adapters, prompt registry,
│  │                        structured-output schemas, RAG retrieval, citation validation
│  ├─ db/                  Kysely client, schema types, repositories, RLS-aware session helpers
│  ├─ ui/                  design tokens, primitives, composite components
│  └─ config/              shared tsconfig, eslint, env schema (Zod-validated)
├─ supabase/
│  ├─ migrations/          SQL migrations (source of truth)
│  ├─ seed/                subjects, competency frameworks, demo content
│  └─ tests/               RLS / policy tests
├─ docs/                   the 7 living documents
└─ e2e/                    Playwright tests
```

### Dependency rules (checked by ESLint `import/no-restricted-paths`)
- `core/domain` imports **nothing** except other domain modules and Zod.
- `core/services` may import `domain`, `db`, `ai`; never `apps/*` or React.
- `ai` never imports `db` or `domain` (it receives plain data and returns validated data).
- `apps/web` UI components call services only through server actions or route handlers; no direct DB access in components.
- Client components never import `db`, `ai`, or `services` (enforced with the `server-only` package).

## 5. Layer responsibilities

| Layer (spec §18) | Location | Responsibility |
|---|---|---|
| 1. User interface | `apps/web`, `packages/ui` | Rendering, client state, optimistic UI, accessibility. |
| 2. Application services | `packages/core/services` | Use cases (`acceptLearningPath`, `submitAttempt`, `reviewCard`, `askTutor`), authorization checks, transactions, enqueuing jobs. |
| 3. Learning domain logic | `packages/core/domain` | FSRS scheduling, mastery estimation, gap detection, next-best-action scoring, curriculum graph validation (DAG checks). |
| 4. AI orchestration | `packages/ai` | Prompt templates (versioned), model routing, structured outputs, streaming, tool definitions, retrieval, citation validation, safety filters. |
| 5. Data persistence | `packages/db`, `supabase/migrations` | Schema, RLS, repositories, typed queries. |
| 6. Document processing | `packages/core/jobs/ingest-*` | Extraction, normalization, chunking, embedding, indexing. |
| 7. Analytics | `learning_events` table + SQL views/materialized views | Event capture; derived metrics computed in SQL/jobs. |
| 8. Background jobs | `apps/worker` + `generation_jobs` | Retries with backoff, failed jobs kept with their error, idempotency keys, stale-lock reclaim. |
| 9. External integrations | adapters in `packages/ai`, `packages/core/integrations` | Each behind an interface; credentials server-side only. |

## 6. Key flows

### 6.1 Generate a learning path (MVP)
1. User submits topic/goal/level/deadline → server action validates (Zod) → `curriculumService.requestPath()`
   creates `generation_jobs` row (`pending`) and enqueues `curriculum.generate`.
2. Worker calls Claude with a structured-output schema (modules, lessons, objectives, concepts,
   prerequisite edges, estimated minutes).
3. Output is Zod-validated, then **domain-validated**: the prerequisite graph must be a DAG, every lesson
   needs ≥ 1 objective, concept names are de-duplicated against the existing concept catalogue. On failure,
   one automatic repair attempt with the validation errors; after that, the job fails visibly.
4. Draft saved as `learning_paths.status = 'draft'`. UI (subscribed with Supabase Realtime or polling)
   shows the draft for review and editing → user accepts → `status = 'active'`, enrollment and the
   learner-concept rows are created.

### 6.2 Lesson open
- If `lesson_versions` has no content: generate synchronously with streaming (the user watches it
  stream in), persist on completion. Later opens are served from the DB. Regenerating creates a new
  version; earlier versions are kept.

### 6.3 Attempt → evidence → learner model
1. `submitAttempt` grades the response (deterministic for MCQ/TF/fill-in; AI rubric for short answer).
2. Writes `responses` + one `mastery_evidence` row per tagged concept.
3. Domain `updateMastery(currentState, evidence[]) → newState` (pure) → persisted to `learner_concept_states`.
4. Emits `learning_events`; Next Move cache is invalidated.

### 6.4 Tutor message
_Built in F12 as: `POST /api/tutor/[lessonId]/messages` (NDJSON stream) → `tutorService.startTurn()`
stores the question and an empty answer, then streams; see D-026. Gaps, rolling summaries and the
classifier (steps 1 and 3 below) are not built yet._

1. Route handler (SSE) → `tutorService.reply()` builds a **context packet** (learner profile summary,
   current lesson excerpt, objective, top gaps, last N turns + rolling summary).
2. Streams Claude output to the client; persists the final message, token usage, and prompt version.
3. Optional post-turn classifier (cheap model, async) extracts "evidence of understanding" or
   "misconception" signals → `mastery_evidence` with low weight and `source='tutor'`.

### 6.5 Source ingestion (Phase 3)
Upload → Storage (private) → `sources` row → enqueue `source.ingest` → extract (pdf/docx/html/text)
→ normalize → structural chunking (headings/pages, ~500–800 tokens, overlap 10–15%) → embed in
batches → `document_chunks` (text, page, heading path, char offsets, embedding) → `status=ready`.
_R1 (D-034): built without the embedding step. The browser uploads straight to the private bucket with
a signed URL; the worker sniffs, deduplicates, extracts (`unpdf`, `mammoth`), normalises, chunks and
stores the normalised text (`source_texts`) that chunk offsets and the reader point into._

## 7. Security architecture (summary; details in DATABASE_SCHEMA.md §RLS and AI_SYSTEM.md §8)
- RLS on every table holding user data; the service role is used **only** in the worker and in
  narrowly scoped server code, never in the browser.
- All mutations go through server actions/route handlers with Zod validation and authorization in the service.
- Rate limiting: Postgres-backed token buckets per user per action class (AI chat, generation, upload).
- Uploaded files: MIME sniffing, size caps, extension allow-list, extraction in the worker (never in
  the web process), no execution of embedded content.
- Prompt injection: source text is always passed as *document data*, never as instructions; the model
  gets no tools that cross users or have side effects without server-side checks.
- Secrets live only in server env; the env schema is validated at boot; `NEXT_PUBLIC_*` holds only the Supabase URL and anon key.
- Account deletion is a hard delete cascade plus a storage purge job; export is a JSON bundle job.

## 8. Scalability path
- Read-heavy dashboards: per-user aggregates in `learner_daily_stats` (updated by events/jobs).
- pgvector HNSW indexes; partitioning `learning_events` by month once large.
- The worker scales horizontally: `FOR UPDATE SKIP LOCKED` claims, guarded writes (`locked_by`) and lock timeouts make concurrent consumers safe.
- Institutional use: `organizations` + `memberships` tables exist from day one (unused in the MVP) so RLS
  policies can extend to org-scoped access without a rewrite.

## 9. Environments
`local` (Supabase CLI in Docker + `pnpm dev`) → `preview` (per-PR Vercel + Supabase branch) → `production`.
CI: typecheck, lint, unit tests, RLS tests, Playwright smoke on preview.

## Phase 1 implementation notes (2026-12-10)
- **What exists:** `apps/web`, `packages/{core,ai,db,ui}`, `supabase/migrations`, `e2e/`. `apps/worker` arrives with the first job (Phase 2).
- **Request path:** `src/proxy.ts` (session refresh, CSP nonce, signed-out redirect) → server component or server action →
  `packages/core/services` → `packages/db` repositories inside `asUser()` (RLS) → Postgres. See D-015, D-016.
- **Import boundaries** are enforced by ESLint (`eslint.config.mjs`): pages and actions cannot import `@lumen/db`;
  components cannot import services; `domain` imports nothing with side effects.
- **Forms** submit through server actions via `useFormAction` (keeps typed values after a validation error, which React 19
  form actions would otherwise reset). Every action re-validates with the same Zod schema the client uses.
- **AI:** see D-019 and AI_SYSTEM.md. The API key is read only on the server (`src/server/env.ts`, `server-only`).
- **Design system:** see DESIGN_SYSTEM.md.

## Phase 2A notes: worker and path generation
- **Flow:** form → `requestPath` (validate, check goal and subject ownership, rate limit `ai_curriculum`,
  one open request per learner) → `generation_jobs` row → NOTIFY → worker claims → `generateCurriculumJob`
  (budget check → model call → `normalizeCurriculum` → one repair round if needed → save draft under a
  per-subject advisory lock) → job `succeeded` with `result_ref.pathId`. The browser polls
  `/api/generations/[id]` (session required, own jobs only via RLS) and opens the draft.
- **Worker** (`apps/worker`): `WORKER_CONCURRENCY` claim loops (default 2), LISTEN `lumen_jobs` plus a
  `WORKER_POLL_MS` fallback, heartbeat while a handler runs, graceful stop on SIGINT/SIGTERM (finishes the
  current job). Without `ANTHROPIC_API_KEY` it starts, logs `worker.ai_disabled`, and AI jobs fail with a
  plain message; the web app hides the AI controls in that case, so learners do not create such jobs.
- **Failure messages:** handlers throw `JobError(userMessage, retryable)`; anything else is logged in full
  but shown to the learner as a generic message. `payload` and `last_error` are not readable by learners
  (column grants).
- **Handlers** are registered in `packages/core/src/jobs/index.ts`; adding a job kind is a handler plus a
  `kind` constant.

## Phase 2 notes: lessons (F8)
- **Generated on first open** (PRD M7): the lesson page asks for the lesson (server action) when it has
  no content; the request becomes a `lesson.generate` job with `target_id = lesson id`. The worker
  streams the model's Markdown into a `lesson_versions` row, saving the text every ~0.9 s; the page polls
  `/api/lessons/[id]/live` every 1.2 s and shows the text as it arrives (D-024). When the version is
  ready the page refreshes and the server renders the final lesson. While a learner reads a written
  lesson, the next one is written ahead (D-039). A lesson of a path made from a notebook is written from
  the passages stored for it in `lesson_passages`, through the cited stream, and keeps its checked
  citations in `lesson_citations` (D-040).
- **Rendering** (D-025): `react-markdown` (no raw HTML) + GFM + KaTeX + Shiki on the server; the live
  preview on the client skips math and highlighting. Callouts and self-check questions come from a small
  remark plugin (`apps/web/src/lib/markdown/callouts.ts`). Lessons of a course from a notebook (D-040)
  carry `[[n]]` citation markers: the server renderer turns them into chips under a per-render nonce, using
  `lib/markdown/citations.tsx`, which has no `'use client'` so server and client renderers share it.
- **Rewrites:** the learner can ask for a simpler, deeper, example-rich or different explanation. Each
  is a new immutable version; the previous one stays readable until the new one is ready.
- **Progress:** `lesson_progress` stores reading time (heartbeats only while the tab is visible), the
  scroll position for "continue where you left off", and "read" status. Reading every lesson completes
  the enrolment. Completion is not mastery; mastery comes from evidence (F9/F10).
