# Product Requirements — Universal AI Learning Ecosystem

> Status: **Phase 0 draft** · Last updated: 2026-12-10
> Source: Master Product Specification (owner-supplied). This document distills it into
> testable requirements and defines the MVP. Where this document and the master spec
> differ, this document reflects an agreed scoping decision recorded in `DECISIONS.md`.

**Working name:** *Lumen* (placeholder: the product name is still open, see DECISIONS.md, open question Q7).
**Promise:** Learn anything. Understand everything you can. Build real skills. Keep growing.

---

## 1. Current state of the repository

| Item | Finding |
|---|---|
| Repository | `html-portfolio`: one commit (`Initial commit`), one file (`README.md`, one line). |
| Existing code | None. No package manifest, no framework, no tests, no CI. |
| Constraints inherited | None. This is a greenfield build, so there is no existing code to keep. |
| Tooling available in dev container | Node 22, pnpm, Docker, `psql`. |

**Implication:** every technology choice is open. Choices are justified in `ARCHITECTURE.md` and
recorded in `DECISIONS.md`.

---

## 2. Users and personas

| Persona | Example need | MVP? |
|---|---|---|
| Independent adult self-learner | "Teach me statistics from zero." | ✅ Primary |
| Career changer | "Get me job-ready in Python data analysis." | ✅ Primary |
| College student | "Help me master organic chemistry for my exam." | ✅ |
| Working professional | "Learn finance fundamentals for my new role." | ✅ |
| Hobbyist | "Learn photography composition for fun." | ✅ |
| Researcher | "Synthesize these 20 papers." | Phase 3 (Research Lab) |
| Teen learner (13–17) | Age-appropriate tutoring | Post-MVP (needs safeguards, see Q3) |
| Child (<13) | Guardian-managed learning | Post-MVP (COPPA/GDPR-K, see Q3) |
| Educator / Guardian / Org admin | Manage learners | Phase 6 |

## 3. Product principles → enforceable rules

| Principle | How the product enforces it |
|---|---|
| Understanding over memorization | Mastery needs **multiple evidence types**, not just recall (see §6.4). |
| Competency over completion | Finishing a lesson never raises mastery on its own. |
| Personalization | Every recommendation reads the learner model. |
| Practical application | Each learning path includes application exercises and, later, projects. |
| Long-term retention | FSRS scheduling; mastery decays with predicted retrievability. |
| Evidence-based techniques | Retrieval practice, spacing, interleaving, elaborative feedback. |
| Transparency about AI | Every AI artifact is labelled; grounded vs general vs uncertain claims are marked visually. |
| Accessibility | WCAG 2.2 AA is a release gate, not a later phase. |
| Gamification optional | Gamification can be switched off per user; it never gates learning. |

---

## 4. The six environments + intelligence layer

1. **Learning Home**: dashboard and "Your Next Move".
2. **Academy**: subjects, learning paths, lessons, assessments.
3. **Research Lab**: notebooks, sources, grounded AI, study material, audio.
4. **Knowledge Center**: flashcards (FSRS), knowledge graph, personal library.
5. **Mastery Studio**: projects, AI mentor, rubrics, portfolio.
6. **Analytics**: progress, retention, gaps, insights.
- **Learning Intelligence Engine** (shared layer): learner model, mastery, gap detection, next best action.
- **AI Tutor**: available in every environment, context-aware.

---

## 5. MVP definition

### 5.1 The MVP's job
The MVP has to prove the **core loop**: a learner can go from no knowledge to measured,
retained competency, with the system adapting to them. It is a vertical slice through
the intelligence layer, not a shallow pass across all six environments.

```
Goal ──► AI curriculum ──► Lesson (+ Tutor) ──► Practice/Assessment ──► Evidence
  ▲                                                                       │
  │                                                                       ▼
Next Move ◄── Gap detection ◄── Learner model (concept mastery) ◄── FSRS reviews
```

### 5.2 MVP scope (Phases 1 + 2, plus the minimal Phase 4 engine)

| # | Capability | Acceptance criteria |
|---|---|---|
| M1 | **Auth & account** | Email magic link and OAuth (Google) sign-in; adult age attestation (18+); sign-out; delete account; export data as JSON. |
| M2 | **Onboarding** | Captures goals, self-rated prior knowledge, weekly time budget, preferred explanation style, and gamification on/off. Persisted; editable in Settings. |
| M3 | **Design system & shell** | Tokens, light/dark themes, the core components, app navigation, keyboard accessible, responsive down to 360 px. |
| M4 | **Subject library** | Seeded catalogue of disciplines (data-driven, new ones added without code changes). Browse and search. |
| M5 | **AI learning-path generator** | User enters a topic, goal, level, and deadline. The system produces a validated path: modules → lessons → learning objectives → concepts with prerequisite edges. User can review, edit, reorder, and accept it before it's saved. |
| M6 | **Diagnostic** | Optional short placement quiz marks concepts the learner already knows, so the path skips content they've mastered. |
| M7 | **Lesson environment** | Lesson content is generated on first open and persisted (versioned). Renders Markdown, math (KaTeX), code (syntax highlight), and callouts. Progress, bookmarks, notes, reading preferences. |
| M8 | **AI Tutor (lesson-scoped)** | Side panel with streaming answers; knows the current lesson, objective, and learner gaps. Supports 4 modes in the MVP: Explain Simply, Socratic, Step-by-Step, Real-World Examples. Conversation history persists. |
| M9 | **Assessments** | Generated per lesson/module: multiple choice, true/false, fill-in-the-blank, short answer (AI-graded against a rubric, with the rationale shown). Immediate feedback with explanations. Each item is tagged to concept(s). |
| M10 | **Flashcards + FSRS** | Cards generated from lessons (Q/A and cloze) or created manually. Review session with 4-button grading. FSRS scheduling. Due count on Home. |
| M11 | **Learner model** | Per-concept mastery estimate from evidence (assessment, recall, explanation). Decays with retrievability. Visible to the learner with the reason for each estimate. |
| M12 | **Gap detection** | Flags concepts below threshold, and concepts whose prerequisites are weak, before dependent lessons. |
| M13 | **Your Next Move** | Ranked recommendation with a plain-language reason. Candidates: continue lesson, review due cards, remediate gap, revisit prerequisite, take module assessment. |
| M14 | **Learning Home** | Continue learning, Next Move, due reviews, active paths, weekly study time, streak (if enabled). |
| M15 | **Safety & cost controls** | Per-user AI usage quotas, rate limits, input validation, moderation of free-text inputs, an AI-generated label on all generated content. |

### 5.3 Explicitly **not** in MVP
Research Lab (Phase 3), audio, knowledge graph visualization (the graph *data* exists in the MVP),
projects/portfolio, collaboration, educator tools, minors, payments, mobile apps, oral assessment,
coding sandboxes.

### 5.4 MVP success metrics (instrumented from day one)
- Activation: % of signups who accept a learning path and finish one lesson within 24 h.
- Learning: median change in concept mastery after 7 days; FSRS retention close to the target (90%).
- Engagement quality: % of sessions that start from a Next Move recommendation; 4-week retention.
- Trust: tutor answers flagged incorrect by users (thumbs-down + reason) per 1,000 answers.
- Cost: AI cost per weekly active learner (see AI_SYSTEM.md §9).

---

## 6. Functional requirements by environment (full product)

Each requirement carries a phase tag. `FEATURE_STATUS.md` tracks implementation.

### 6.1 Learning Home (P1, refined P4)
- Personalized greeting, Continue Learning, active paths, daily objectives, Next Move (with reason),
  recent notebooks (P3), due reviews, assessment deadlines, weekly stats, retention indicator,
  mastery summary, milestones, streaks (optional).
- Widgets can be shown, hidden, and reordered; the layout is persisted per user. The default layout is minimal.

### 6.2 Academy (P2)
- Subject taxonomy is data-driven (`subjects` table + optional parent), so adding a discipline is a data change.
- Learning paths: browse templates, create custom, AI-generate, import objectives (paste/Markdown),
  set difficulty, deadline, and schedule; track progress.
- Path anatomy: prerequisites, objectives, modules, lessons, exercises, assessments, projects (P5),
  milestones, competency requirements.
- **Levels 0–5** (Absolute Beginner → Expert/Professional) are defined *per competency framework*,
  each level with domain-specific descriptors and evidence requirements, never a bare percentage.
- Lesson environment: rich text, images, diagrams (Mermaid), video/audio embeds, interactive examples,
  code, math, exercises, embedded quizzes, notes/annotations, AI explanations, bookmarks,
  accessibility controls (font size, dyslexia-friendly font, reduced motion, line spacing).

### 6.3 Research Lab (P3)
- Notebooks: title, description, icon/cover, tags, collections, sources, notes, conversations, generated materials.
- Sources: PDF, DOCX, TXT, MD, URL, pasted text; audio transcription (P6). Background ingestion with
  status visible to the user; page/heading/offset metadata kept.
- Grounded assistant: summarize, Q&A, compare, extract concepts, find contradictions, glossary,
  question generation, connections. **Every grounded claim carries a validated citation to a stored
  chunk; claims without a citation are shown as general knowledge or uncertain.**
- Study material generator: study guide, chapter summary, flashcards, quiz, practice exam, glossary,
  outline, mind map, comparison table, revision sheet, discussion questions. All editable and saved.
- Audio Studio (P6): summaries, two-speaker discussions, spoken lessons; speed, bookmarks, transcript.
- **Research → Course conversion (P3):** a notebook becomes a learning path whose lessons keep
  citations back to the sources.

### 6.4 Learning Intelligence Engine (minimal in MVP, full in P4)
- Persistent learner model: subjects, concept mastery, evidence log, gaps, assessment history,
  error patterns, preferences, confidence calibration, retention, consistency, objectives, history.
- **Mastery uses multiple indicators:** retrieval accuracy, assessment performance, retention over time,
  application, explanation quality, transfer to novel problems. Lesson completion contributes nothing.
- **Mastery states:** `unseen → introduced → practicing → proficient → mastered`, with `mastered`
  requiring (a) estimate ≥ threshold, (b) evidence from ≥ 2 distinct evidence types, and (c) at least one
  successful delayed retrieval (≥ 1 day after first exposure). Thresholds can be configured per competency framework.
- Adaptive behaviours: missing prerequisites, recurring misconceptions, difficulty adjustment,
  targeted exercises, alternative explanations, personalized quizzes, review sessions, path
  adjustment, readiness to advance, decayed-mastery review.
- Next Best Action: ranked and explainable (see AI_SYSTEM.md §7).

### 6.5 AI Tutor (MVP partial, full in P2/P4)
- 10 modes: Explain Simply, Socratic, Deep Dive, Step-by-Step, Real-World Examples, Challenge,
  Exam Prep, Teach Me Differently, Professional-Level, Guided Practice.
- Behaviour contract: checks understanding with questions, withholds solutions while practice is
  more valuable, explains mistakes constructively, adapts to level, connects concepts, flags
  uncertainty, and never treats the learner as understanding something they haven't demonstrated.
- Context: goals, curriculum position, recent lessons, assessment results, gaps, notebook sources
  (with permission), and summaries of prior tutor sessions.

### 6.6 Knowledge Center
- Flashcards (MVP): AI, manual, source-based (P3), image (P4), Q/A, cloze; decks; subjects;
  import/export (CSV + Anki-compatible TSV, P4). FSRS scheduling; due, retention, difficulty, history,
  predicted recall; linked to lessons, concepts, and notebooks.
- Knowledge Graph (P6 UI; data model in MVP): concepts, subjects, prerequisites, relations, mastery
  overlay; clicking a node opens its lessons/notes/sources/assessments.
- Personal Library (P4): unified search across notes, bookmarks, highlights, cards, guides, summaries.

### 6.7 Mastery Studio (P5)
- Generated projects scaled to competency, with objectives, prerequisites, instructions,
  materials, milestones, rubric, submission, feedback, and final assessment.
- Types: programming, research paper, case study, creative, math, business sim, design, language, professional scenario.
- AI mentor gives hints, explanations, debugging help, and rubric-based feedback, and **never writes the whole solution**.
- Portfolio: private by default; publishing requires explicit opt-in per item; a clear statement that
  achievements here are not accredited qualifications.

### 6.8 Assessment & Analytics
- Item types: MCQ, T/F, fill-in-the-blank, short answer, long-form (P4), practical (P5),
  scenario (P4), coding (P5), oral (P6).
- Feedback: immediate where appropriate, explanations, breakdown by concept, remediation links,
  historical comparison.
- Analytics (P4): progress, mastery, retention, trends, study time, consistency, skills, gaps,
  projects, velocity; AI insights that are **specific and actionable**; no vanity metrics.

### 6.9 Gamification & Community
- Gamification (P4, optional): XP for *demonstrated* progress (mastery transitions, successful
  delayed recall), not for time spent or clicks.
- Community (P6): study groups, shared notebooks, discussion, group projects, peer review,
  classrooms; roles: learner, educator, guardian, group admin, org admin.

---

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| Accessibility | WCAG 2.2 AA; full keyboard navigation; screen-reader labels; prefers-reduced-motion; contrast-checked tokens. |
| Performance | Home TTI < 2.5 s on mid-range mobile (4G); tutor first token < 2 s at p50; FSRS review action < 100 ms. |
| Reliability | AI failures degrade gracefully, with retry and a clear error state; nothing generated is lost. |
| Security | RLS on every user-data table; secrets server-side only; validated input; file scanning (P3). |
| Privacy | Data export and deletion; minimal PII; AI provider data-handling disclosed; no training on user data. |
| Observability | Structured logs, error tracking, AI request ledger (tokens, cost, latency, prompt version). |
| Internationalization | UI strings externalized from day one; English at launch. |
| Content honesty | Every AI-generated artifact labelled; grounded/general/uncertain claim tiers in Research Lab. |

---

## 8. Open product questions
Tracked in `DECISIONS.md` under "Open questions needing owner input".
