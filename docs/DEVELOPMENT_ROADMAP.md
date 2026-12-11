# Development Roadmap

> Last updated: 2026-12-10 · Current phase: **Phase 0: Product & Architecture (in review)**

## Feature dependency map

```
                         ┌─────────────────────────┐
                         │ F0 Repo, CI, env schema │
                         └───────────┬─────────────┘
              ┌──────────────────────┼───────────────────────┐
     ┌────────▼────────┐   ┌─────────▼─────────┐   ┌─────────▼────────┐
     │ F1 Design system│   │ F2 DB + RLS + Auth│   │ F3 AI layer      │
     │ & app shell     │   │ (profiles, prefs) │   │ (provider, ledger│
     └────────┬────────┘   └─────────┬─────────┘   │  quotas, prompts)│
              │                      │             └─────────┬────────┘
              └──────────┬───────────┘                       │
                ┌────────▼────────┐                          │
                │ F4 Onboarding   │                          │
                └────────┬────────┘                          │
      ┌──────────────────┼───────────────────────────────────┤
┌─────▼──────┐  ┌────────▼─────────┐               ┌─────────▼─────────┐
│ F5 Subjects│─►│ F6 Concept graph │◄──────────────│ F7 Path generator │
│ catalogue  │  │ data model + DAG │               │ (+ job queue)     │
└────────────┘  └────────┬─────────┘               └─────────┬─────────┘
                         │                                   │
                ┌────────▼─────────┐                ┌────────▼─────────┐
                │ F9 Learner model │◄───────────────│ F8 Lesson env +  │
                │ evidence/mastery │                │    lesson gen    │
                └──┬──────────┬────┘                └────┬────────┬────┘
                   │          │                          │        │
         ┌─────────▼──┐  ┌────▼──────────┐   ┌───────────▼──┐ ┌───▼────────┐
         │F11 FSRS +  │  │F10 Assessments│   │ F12 Tutor     │ │ F13 Notes/ │
         │ flashcards │  │ + grading     │   │ (lesson ctx)  │ │ bookmarks  │
         └─────────┬──┘  └────┬──────────┘   └──────────────┘ └────────────┘
                   └────┬─────┘
               ┌────────▼──────────┐
               │F14 Gaps + Next    │
               │ Best Action       │
               └────────┬──────────┘
               ┌────────▼──────────┐
               │F15 Learning Home  │  ◄── MVP complete
               └───────────────────┘
 Post-MVP:  Research Lab (needs F2,F3,F7,F11) → Research→Course (needs F7)
            Analytics/insights (needs F9,F10,F11) · Projects/Portfolio (needs F9, competencies)
            Knowledge graph UI (needs F6,F9) · Audio (needs Research Lab) · Community (needs orgs/RLS D)
```

## Milestones

Each milestone ends with: features verified end-to-end, tests green, responsive check, docs updated.

### Phase 0: Product & architecture ✅ drafted / ⏳ owner review
- [x] Inspect repository; document current state
- [x] PRD with MVP definition
- [x] Architecture, database schema, AI system design
- [x] Dependency map & milestones
- [ ] **Owner sign-off on open decisions (DECISIONS.md Q1–Q8)**

### Phase 1: Foundation (MVP part 1): built, pending live auth/AI verification (see FEATURE_STATUS.md)
| ID | Deliverable | Done when |
|---|---|---|
| F0 | pnpm monorepo, strict TS, ESLint boundaries, Vitest, Playwright, GitHub Actions CI, Zod env schema | CI green on an empty app; boundary lint fails when violated |
| F1 | Design tokens (light/dark), typography, core components (Button, Input, Select, Dialog, Toast, Tabs, Card, Skeleton, EmptyState, ErrorState), app shell & nav | Storybook-free component gallery route; axe checks pass |
| F2 | Supabase local stack, first migrations (profiles, prefs, goals, subjects, orgs), RLS + RLS tests, auth (magic link + Google), session handling | User B cannot touch user A's data (tests); sign-in/out works |
| F3 | `packages/ai`: provider interfaces, Anthropic adapter, prompt registry, `ai_requests` ledger, quotas, rate limits | Live smoke test of one structured generation behind a feature flag; ledger rows written |
| F4 | Onboarding flow + Settings (preferences, gamification toggle, data export/delete request) | Persisted and editable; e2e test |

### Phase 2: Core learning (MVP part 2)
| ID | Deliverable |
|---|---|
| F5 | Subject catalogue seed + browse/search |
| F6 | Concepts, edges, DAG validation (domain), concept de-duplication |
| F7 | Postgres job queue + worker (D-021); AI learning-path generator with review/edit/accept; optional diagnostic |
| F8 | Lesson environment: streaming generation, versioning, rendering (MD, KaTeX, code; Mermaid deferred, D-025), progress, reading prefs |
| F12 | Tutor side panel, 4 modes, persistent conversations, context packets, prompt caching (built; D-026) |
| F10 | Assessment generation, MCQ/TF/fill-in/short-answer, auto + AI rubric grading, feedback (built; D-027) |
| F13 | Notes and bookmarks in lessons (built; D-028) |

### Phase 2b: Minimal intelligence engine (completes the MVP)
| ID | Deliverable |
|---|---|
| F9 | Evidence log, mastery estimation, state machine, explanations (built; D-029) |
| F11 | Flashcards (AI + manual, Q/A + cloze), decks, FSRS review session (built; D-030) |
| F14 | Gap detection + Next Best Action with reasons (built; D-031) |
| F15 | Learning Home: Next Move, continue, due reviews, active paths, weekly time, streak (optional) (built; D-032) |
| — | **MVP hardening:** accessibility audit, responsive pass, error/empty/loading states, quota UX, security review |

### Phase 3: Research Lab
Notebooks, uploads, ingestion pipeline, hybrid retrieval, grounded chat with validated citations,
summaries, study-material generator, source-based flashcards, Research → Course conversion.
Milestones R1–R6 and the open decisions: [RESEARCH_LAB_PLAN.md](RESEARCH_LAB_PLAN.md) (approved; D-033).
R1 notebooks and sources: built (D-034). R2 search by words and meaning: built (D-035). R3 grounded questions with checked citations: built (D-036). R4a study materials: built (D-037). R4b flashcards and quizzes from sources: built (D-038). R5 Research → Course: built (D-040). Next: R6.

### Phase 4: Full Learning Intelligence
Misconception tracking, all 10 tutor modes, difficulty adaptation, FSRS parameter optimization,
personal library & search, analytics environment with AI insights, optional gamification, CSV/Anki import-export,
offline evaluation of BKT/IRT vs the MVP mastery model.

### Phase 5: Mastery Studio
Competency rubrics, generated projects, AI mentor, submissions & evaluations, portfolio with opt-in publishing.

### Phase 6: Advanced ecosystem
Knowledge-graph visualization, audio studio (TTS/STT), collaboration, study groups, educator & guardian
tools, institutions, **minors support** (after legal review).

### Phase 7: Production readiness
External security audit, load tests, accessibility certification, monitoring/alerting, runbooks,
backup/restore drills, documentation, launch checklist.

## Change log
- 2026-12-10: Phase 0 documents drafted.
- 2026-12-19: MVP features F1–F15 built; Research Lab plan drafted.
- 2026-12-20: Research Lab R1 (notebooks, sources, ingestion, reader) built.
- 2026-12-21: Research Lab R2 (notebook search: words and meaning, fused) built.
- 2026-12-22: Research Lab R3 (grounded questions with checked citations) built.
- 2026-12-23: Research Lab R4a (study materials from whole sources, with checked citations) built.
- 2026-12-24: The next lesson is written ahead while the learner reads (D-039).
- 2026-12-24: Research Lab R4b (flashcards and quizzes from a notebook's sources, each linked to its passage) built.
- 2026-12-25: Research Lab R5 (a course from a notebook, lessons citing their passages) built.
