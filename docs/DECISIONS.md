# Decisions

Architecture Decision Records (lightweight). Status values: **Proposed** (awaiting owner),
**Accepted**, **Superseded**. ⚠ = affects cost, complexity, or future capability, so it needs owner approval
(spec instruction #19).

## Open questions needing owner input

| # | Question | Recommendation | Why it matters |
|---|---|---|---|
| Q1 | **Repository:** build in `html-portfolio`, or a new repo/rename? | New repo or rename to the product name. | The repo name suggests a personal portfolio; this is a large product. |
| Q2 ⚠ | **Hosting stack:** Supabase Cloud + Vercel + small worker host (Fly.io/Railway)? | Yes. | Monthly cost (starts near free tiers, roughly $25–$75/mo once on paid tiers before AI usage) and vendor commitment. |
| Q3 ⚠ | **Minors at launch:** adults only (18+) for MVP? | Yes: adults only; the schema supports age bands; teens/children after legal review (COPPA, GDPR-K, state laws). | Supporting under-13s requires verifiable parental consent flows and stricter data handling. |
| Q4 ⚠ | **Job queue:** pgmq inside Postgres vs a managed service (Inngest/Trigger.dev)? | pgmq + our own worker. | No extra vendor; slightly more code for retries and observability. |
| Q5 ⚠ | **AI provider and models:** Claude `claude-opus-5-5` for all features at launch, with per-feature routing configurable? | Yes; revisit with eval data before moving any feature to a cheaper model. | AI is the largest variable cost. |
| Q6 ⚠ | **Embeddings provider** (needed from Phase 3): Voyage AI? | Voyage AI. | Second AI vendor + key; changing it later means re-embedding everything. |
| Q7 | **Product name & brand direction** | Placeholder "Lumen" until decided. | Affects the design system and domain. |
| Q8 | **Monetization model** (free tier limits, subscription) | Defer billing to post-MVP, but enforce quotas from day one. | Notebook/AI limits referenced in the spec need numbers. |

---

## Accepted / proposed records

### D-001: Greenfield build; nothing to preserve
- **Status:** Accepted (fact). Repo contains only a one-line README.

### D-002: TypeScript monorepo with pnpm workspaces
- **Status:** Proposed. **Context:** six environments share one domain; layer boundaries must hold.
- **Decision:** `apps/web`, `apps/worker`, `packages/{core,ai,db,ui,config}`; ESLint enforces the import boundaries.
- **Consequences:** slightly more setup; stops domain logic from leaking into UI code.

### D-003: Next.js App Router on Node runtime
- **Status:** Proposed. RSC for dashboards, server actions for mutations, SSE route handlers for streaming.

### D-004 ⚠: Supabase (Postgres, Auth, Storage, pgvector, pgmq)
- **Status:** Proposed (see Q2, Q4). One managed platform covers relational data, isolation (RLS), vectors,
  files, and queues. Exit path: it's standard Postgres, and Auth/Storage sit behind adapters.

### D-005: SQL migrations as the source of truth; Kysely for typed queries
- **Status:** Proposed. RLS, triggers, and vector indexes are SQL-native; avoids a second schema DSL drifting from the policies.

### D-006: Learning engine is deterministic and separate from the LLM
- **Status:** Proposed. LLMs produce content and evidence; pure TS functions compute mastery, gaps,
  and recommendations. Keeps it explainable and testable, and the cost is zero per decision.

### D-007: Mastery = evidence-weighted estimate with multi-evidence gating
- **Status:** Proposed. See AI_SYSTEM.md §6.2. Lesson completion has zero weight. Re-evaluated in Phase 4
  against BKT/IRT using the evidence log.

### D-008: FSRS via `ts-fsrs`, wrapped
- **Status:** Proposed. Validated algorithm; review log stored so per-user optimization is possible later.

### D-009: Lessons generated on first open and persisted as immutable versions
- **Status:** Proposed. Avoids paying for content nobody reads; makes content auditable and regenerable.

### D-010: Citations come only from the provider's native citation output, then are validated against stored chunks
- **Status:** Proposed. Meets "never fabricate a citation"; unvalidated claims are downgraded, not hidden.

### D-011 ⚠: Model routing per feature, default `claude-opus-5-5`
- **Status:** Proposed (see Q5).

### D-012: Adults-only MVP
- **Status:** Proposed (see Q3).

### D-013: Writes to learner-model tables are service-only
- **Status:** Proposed. RLS grants learners read-only access to their mastery, evidence, and recommendations,
  so mastery can't be self-assigned through the public API.

### D-014: No fake AI in production code paths
- **Status:** Accepted (spec rule). Test doubles live only under test directories and are excluded from builds.
