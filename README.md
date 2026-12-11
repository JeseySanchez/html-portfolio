# Universal AI Learning Ecosystem (working name: Lumen)

An AI-powered learning platform that takes anyone from complete beginner to demonstrated competency:
structured learning paths, a context-aware AI tutor, a source-grounded research lab, spaced repetition,
and a learner model that adapts everything to the individual.

**Status:** Phase 1 (foundation) built: sign-in, onboarding, goals, settings, AI layer. See [docs/FEATURE_STATUS.md](docs/FEATURE_STATUS.md).

## Project documents (source of truth)
| Document | Purpose |
|---|---|
| [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Requirements and the MVP definition |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, tech choices, layer boundaries |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Relational schema, RLS model, indexes |
| [docs/AI_SYSTEM.md](docs/AI_SYSTEM.md) | AI orchestration, RAG, tutor, learning-engine algorithms |
| [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) | Dependency map and milestones |
| [docs/FEATURE_STATUS.md](docs/FEATURE_STATUS.md) | Per-feature implementation status |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decisions and open questions |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Visual identity, tokens, components |

## Development setup
Requirements: Node 22, pnpm 10, Docker (for the Supabase CLI), the [Supabase CLI](https://supabase.com/docs/guides/local-development).

```bash
pnpm install
supabase start                       # Postgres, Auth, Mailpit; applies supabase/migrations
cp apps/web/.env.example apps/web/.env.local
# fill NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY from `supabase status`
# optional: ANTHROPIC_API_KEY to enable AI features (server-only; never prefix it with NEXT_PUBLIC_)
# optional: VOYAGE_API_KEY for Research Lab search by meaning (server-only; without it search matches words)
pnpm dev                             # web app (http://localhost:3000) + background worker; sign-in emails at http://127.0.0.1:54324
```

`pnpm dev` runs two processes: the Next.js app and `apps/worker`, which picks up queued jobs such as
learning-path generation. The worker reads `apps/web/.env.local`. In production run it separately with
`pnpm worker` (settings: `DATABASE_URL`, `ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) for Research Lab files, `VOYAGE_API_KEY` (and optional `VOYAGE_MODEL`) for search by meaning, optional `WORKER_CONCURRENCY`, `WORKER_POLL_MS`).
Without an Anthropic key, path planning is hidden in the app and the worker leaves AI jobs queued.

## Checks
| Command | What it runs |
|---|---|
| `pnpm typecheck` | TypeScript across all packages, e2e and test setup |
| `pnpm lint` | ESLint, including layer import boundaries |
| `pnpm test` | Unit and property tests |
| `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test:db` | Migrations, RLS, job-queue and worker tests in a throwaway database on any Postgres 16 |
| `pnpm build && pnpm e2e` | Production build, then Playwright on desktop and mobile (public pages, axe) |

CI runs all of these on every push (`.github/workflows/ci.yml`).
