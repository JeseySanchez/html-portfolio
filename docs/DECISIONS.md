# Decisions

Architecture Decision Records (lightweight). Status values: **Proposed** (awaiting owner),
**Accepted**, **Superseded**. ⚠ = affects cost, complexity, or future capability, so it needs owner approval
(spec instruction #19).

## Owner decisions (answered 2026-12-10: all recommendations approved)

| # | Question | Decision | Why it matters |
|---|---|---|---|
| Q1 | **Repository:** build in `html-portfolio`, or a new repo/rename? | Build here for now; rename or move once the product name is final. | The repo name suggests a personal portfolio; this is a large product. |
| Q2 ⚠ | **Hosting stack:** Supabase Cloud + Vercel + small worker host (Fly.io/Railway)? | **Accepted.** | Monthly cost (starts near free tiers, roughly $25–$75/mo once on paid tiers before AI usage) and vendor commitment. |
| Q3 ⚠ | **Minors at launch:** adults only (18+) for MVP? | **Accepted.** Adults only; the schema supports age bands; teens/children after legal review (COPPA, GDPR-K, state laws). | Supporting under-13s requires verifiable parental consent flows and stricter data handling. |
| Q4 ⚠ | **Job queue:** pgmq inside Postgres vs a managed service (Inngest/Trigger.dev)? | **Accepted.** pgmq + our own worker (worker added in Phase 2, when the first job exists). | No extra vendor; slightly more code for retries and observability. |
| Q5 ⚠ | **AI provider and models:** Claude `claude-opus-5-5` for all features at launch, with per-feature routing configurable? | **Accepted.** Revisit with eval data before moving any feature to a cheaper model. | AI is the largest variable cost. |
| Q6 ⚠ | **Embeddings provider** (needed from Phase 3): Voyage AI? | **Accepted** (needed from Phase 3). | Second AI vendor + key; changing it later means re-embedding everything. |
| Q7 | **Product name & brand direction** | **Accepted:** "Lumen" is the working name. | Affects the design system and domain. |
| Q8 | **Monetization model** (free tier limits, subscription) | **Accepted.** No billing yet; a $5/month AI budget per user plus rate limits are enforced. | Notebook/AI limits referenced in the spec need numbers. |

---

## Accepted / proposed records

### D-001: Greenfield build; nothing to preserve
- **Status:** Accepted (fact). Repo contains only a one-line README.

### D-002: TypeScript monorepo with pnpm workspaces
- **Status:** Accepted. **Context:** six environments share one domain; layer boundaries must hold.
- **Decision:** `apps/web`, `apps/worker`, `packages/{core,ai,db,ui,config}`; ESLint enforces the import boundaries.
- **Consequences:** slightly more setup; stops domain logic from leaking into UI code.

### D-003: Next.js App Router on Node runtime
- **Status:** Accepted. RSC for dashboards, server actions for mutations, SSE route handlers for streaming.

### D-004 ⚠: Supabase (Postgres, Auth, Storage, pgvector, pgmq)
- **Status:** Accepted (see Q2, Q4). One managed platform covers relational data, isolation (RLS), vectors,
  files, and queues. Exit path: it's standard Postgres, and Auth/Storage sit behind adapters.

### D-005: SQL migrations as the source of truth; Kysely for typed queries
- **Status:** Accepted. RLS, triggers, and vector indexes are SQL-native; avoids a second schema DSL drifting from the policies.

### D-006: Learning engine is deterministic and separate from the LLM
- **Status:** Accepted. LLMs produce content and evidence; pure TS functions compute mastery, gaps,
  and recommendations. Keeps it explainable and testable, and the cost is zero per decision.

### D-007: Mastery = evidence-weighted estimate with multi-evidence gating
- **Status:** Accepted. See AI_SYSTEM.md §6.2. Lesson completion has zero weight. Re-evaluated in Phase 4
  against BKT/IRT using the evidence log.

### D-008: FSRS via `ts-fsrs`, wrapped
- **Status:** Accepted. Validated algorithm; review log stored so per-user optimization is possible later.

### D-009: Lessons generated on first open and persisted as immutable versions
- **Status:** Accepted. Avoids paying for content nobody reads; makes content auditable and regenerable.

### D-010: Citations come only from the provider's native citation output, then are validated against stored chunks
- **Status:** Accepted. Meets "never fabricate a citation"; unvalidated claims are downgraded, not hidden.

### D-011 ⚠: Model routing per feature, default `claude-opus-5-5`
- **Status:** Accepted (see Q5).

### D-012: Adults-only MVP
- **Status:** Accepted (see Q3).

### D-013: Writes to learner-model tables are service-only
- **Status:** Accepted. RLS grants learners read-only access to their mastery, evidence, and recommendations,
  so mastery can't be self-assigned through the public API.

### D-014: No fake AI in production code paths
- **Status:** Accepted (spec rule). Test doubles live only under test directories and are excluded from builds.

### D-015: Next.js 16 `proxy.ts` for session refresh and CSP
- **Status:** Accepted. Next.js 16 renamed middleware to `proxy`. It refreshes the Supabase session cookie,
  sets a per-request nonce-based Content-Security-Policy (`strict-dynamic`), and redirects signed-out visitors
  away from protected paths. Pages still check the session themselves; the proxy is not the security boundary.

### D-016: RLS enforced for server-side SQL via `asUser()`
- **Status:** Accepted. The server connects to Postgres directly (Kysely + pg), not through PostgREST. Every
  user-scoped query runs inside `asUser(db, userId, fn)`: a transaction that sets `role authenticated` and the
  JWT claims, so the same RLS policies apply as for a browser client. `asSystem()` is reserved for
  service-only tables (`ai_requests`, quotas, rate limits, audit log) and is never reachable from UI code
  (ESLint import boundaries).

### D-017: Hand-written Kysely types until the schema settles
- **Status:** Accepted (temporary). `packages/db/src/schema.ts` mirrors the migrations by hand. The DB test suite
  checks the shape that matters (RLS on every table, export coverage, cascade rules). Switch to generated
  types (`supabase gen types` / kysely-codegen) with a CI drift check in Phase 2.

### D-018: DB tests run on plain Postgres with a test-only auth shim
- **Status:** Accepted. `supabase/tests/shim/auth-shim.sql` creates the roles, the `auth` schema, `auth.users`
  and `auth.uid()` that Supabase provides, so migrations and RLS policies run on a vanilla Postgres 16
  (CI service container or local). Each run creates and drops a throwaway database. The shim is never applied
  to a real Supabase project.

### D-019: AI calls go through one adapter with a ledger, budget, and rate limit
- **Status:** Accepted. `packages/ai` streams `claude-opus-5-5` with structured outputs (Zod schemas),
  server-side refusal fallbacks (`fallbacks: "default"`), and a cached system prompt. Every call writes an
  `ai_requests` row (tokens, estimated cost, latency, outcome) and adds to the monthly quota. Services check
  the budget and a token-bucket rate limit before calling. With no `ANTHROPIC_API_KEY`, AI features are hidden,
  never faked.

### D-020: Data export is synchronous in Phase 1
- **Status:** Accepted (temporary). A Phase 1 account holds a few KB, so export streams a JSON download
  directly (rate-limited, audited). Move to a queued job with an emailed link once lessons, notes and uploads
  exist (Phase 2+). Account deletion is immediate and cascades from `auth.users`.
