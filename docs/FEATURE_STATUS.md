# Feature Status

> Last updated: 2026-12-20
> Legend: ⬜ not started · 🟨 in progress · ✅ done & verified · ⚠ done with known limitations · ⛔ blocked

| ID | Feature | Phase | Status | Tests | Notes / known limitations |
|---|---|---|---|---|---|
| P0 | Product & architecture docs | 0 | ✅ | n/a | Owner approved Q1–Q8 on 2026-12-10 |
| F0 | Monorepo, CI, tooling | 1 | ⚠ | lint, typecheck, unit, db, e2e | pnpm workspaces, strict TS, ESLint layer boundaries, Vitest (unit + db projects), Playwright, GitHub Actions (checks, database, build + e2e) green on GitHub. |
| F1 | Design system & app shell | 1 | ⚠ | axe (public pages, light + dark, desktop + mobile) | Tokens, light/dark/system themes, Button, Field/Input/Textarea/Select/Checkbox/ChoiceGroup, Dialog, Notice, Skeleton, Spinner, Badge, EmptyState, ErrorState, Mark; app shell with rail + mobile nav; gallery at `/design` (off in production unless `LUMEN_DESIGN_GALLERY=true`). Not built yet: Toast, Tabs (no screen needs them). Signed-in screens not yet screenshot-reviewed (needs auth stack). |
| F2 | Database foundation, RLS, auth | 1 | ⚠ | 29 db tests (RLS isolation, protected columns, rate limits, quotas, cascade, export coverage) | Migrations + RLS verified on Postgres 16 with the auth shim (D-018). Magic-link and Google sign-in are implemented but **not verified end to end**: the local Supabase stack could not be started in the build sandbox. Google is hidden until `AUTH_GOOGLE_ENABLED=true`. |
| F3 | AI layer (provider, ledger, quotas) | 1 | ⚠ | 10 unit + service tests with a scripted model | Anthropic adapter, prompt registry, `ai_requests` ledger, monthly budget, rate limit; first feature is goal refinement ("Draft my goal"). **No live call made yet**: needs `ANTHROPIC_API_KEY`. Without a key the AI control is hidden. |
| F4 | Onboarding & settings | 1 | ⚠ | service tests (onboarding, goals, export, delete) | 3-step onboarding (18+ attestation, first goal, preferences), goals CRUD, settings (profile, preferences, theme, text size, motion, JSON export, account deletion). Signed-in e2e pending a running auth stack. |
| F5 | Subject catalogue | 2 | ⚠ | e2e (protected redirect) | `/subjects` with search, `/subjects/[slug]` with your goals and paths in that subject and a "Plan a path" link. Catalogue is the seeded subjects; no admin UI for adding subjects. Signed-in screens not screenshot-reviewed (needs auth stack). |
| F6 | Concept graph data model | 2 | ⚠ | unit (cycle detection, property tests) + db (dedupe, read-only RLS) | `concepts` + `concept_edges`, shared per subject, append-only, kept acyclic (D-022). No embeddings yet, so near-duplicate concepts with different slugs are not merged. No graph UI (Phase 6). |
| F7 | Learning-path generator + job queue | 2 | ⚠ | 13 unit (curriculum validation) + 14 service + 16 queue/RLS + 2 worker db tests; e2e (redirects, 401 status API) | Postgres job queue + `apps/worker` (D-021); request form (from a goal, subject or free topic), live progress with cancel, draft review (rename, reorder, remove), accept → enrolment, archive, delete. Limit: 3 plans, refilling 5 a day. **No live AI call made yet** (needs `ANTHROPIC_API_KEY`); tested with a scripted model. No placement diagnostic yet. Lessons are listed but can't be opened until F8. |
| F8 | Lesson environment | 2 | ⚠ | 9 unit (state, prompt) + 7 renderer + 8 db (versions, RLS, progress) + 8 service tests with a streaming scripted model; e2e (renderer + axe light/dark, redirects, API auth/CSRF) | Lessons written on first open and shown as they're written (D-024); the next lesson written ahead after about 20 s of reading the current one, within the lesson rate limit and budget (D-039); versioned rewrites (simpler / deeper / more examples / different angle); Markdown, KaTeX math, highlighted code, callouts and hidden-answer self-checks (D-025); reading time, resume position, mark as read (completes the enrolment); reading settings (typeface, line length, spacing, text size). **No live AI call made yet.** Not built: Mermaid diagrams (deferred), reporting a mistake in a lesson. Signed-in lesson page not screenshot-reviewed; the renderer is, at `/design/lesson`. |
| F9 | Learner model (evidence & mastery) | 2b | ⚠ | 8 unit (estimate, states, decay, needs review, weights) + 1 db (once per source, private, server-written only) + service assertions in the assessment flow (evidence per concept, quick-retake weight, path view); e2e + axe on `/design/understanding` + redirect | Quiz and test answers become evidence per concept; estimate, confidence and state (practising → proficient → mastered) with a one-sentence reason and what's missing (D-029). "What you know" on the path page and `/paths/[id]/understanding`. Included in the data export. Mastered needs a second kind of evidence, now possible with flashcards (F11). Gaps and next moves use it (F14). Not built: tutor signals, backfill of answers given before F9. |
| F10 | Assessments & grading | 2 | ⚠ | 5 unit (normalising, grading, summary) + 3 db (hidden answer keys, no learner writes) + 4 service tests with a scripted model (generation, repair, grading, limits); e2e on `/design/assessment` (answer form, verdicts, result, axe light/dark) + redirect | Lesson quizzes (5 questions) and module tests (10) written on request with live progress; multiple choice, true/false, fill in the blank, short answer; instant verdict, explanation and strong answer after each question; AI rubric grading for short answers; result by topic, retake, new question sets, earlier scores (D-027). **No live AI call made yet.** Not built: confidence ratings, timed exams, other question types, mastery evidence (F9). Signed-in pages not screenshot-reviewed; the quiz UI is, at `/design/assessment`. |
| F11 | Flashcards + FSRS | 2b | ⚠ | 9 unit (scheduler steps and lapses, previews, recall decay, cloze, validation) + 3 db (RLS: private, server-only schedules/reviews/AI origin; version guard) + 3 service tests with a scripted model (AI set, review flow and evidence, daily new limit, privacy); e2e on `/design/flashcards` (review keyboard flow, cloze, composer, edit/delete, axe) + redirects | Cards on each lesson: make 8 with AI (background job, live progress) or write basic and fill-in-the-gap cards; edit, suspend, delete. `/flashcards`: due and new per path; `/flashcards/[path]`: all cards; `/flashcards/review`: one card at a time, Space to show, 1–4 to rate, interval shown on each rating, learning steps return in the session (D-030). AI-card reviews feed the learner model, and card recall now scales mastery. **No live AI call made yet.** Not built: adjustable retention, per-learner optimisation, image cards, import, decks outside paths. Signed-in pages not screenshot-reviewed; the components are, at `/design/flashcards`. |
| F12 | AI Tutor (lesson-scoped, 4 modes) | 2 | ⚠ | 5 prompt + 1 adapter (abort usage) unit tests; 3 db (ordering, stale replies, RLS: no forged or edited answers) + 4 service tests with a streaming scripted model (history, stop, failure, limits); e2e on `/design/tutor` with a mocked API (streaming, modes, quote, errors, feedback, clear, Escape, axe light/dark) + API auth/CSRF | Side panel on the lesson page (non-modal; full screen on phones; the page reflows beside it on large screens). Streaming answers with Stop; four modes; ask about selected lesson text; suggested starter questions; thumbs up/down; clear conversation; history kept per lesson (D-026). **No live AI call made yet.** Not built: tutor tools, mastery signals (F9), rolling summaries, moderation classifier. |
| F13 | Notes & bookmarks | 2 | ⚠ | 5 unit (heading ids, input, cursor) + 4 db (RLS: private, only readable lessons, fixed quote, checks, cascade) + 4 service tests (CRUD, search, paging, ownership, draft paths, bookmarks); e2e on `/design/notes` (heading ids, quoting a selection, edit, delete confirm, notes page, axe light/dark) + redirect | Notes under each lesson (Markdown and math, optional quoted passage and section, edit, delete with confirmation); "Add note" in the lesson toolbar quotes selected text; one bookmark per lesson that remembers the section; `/notes` page with bookmarks, search, path filter and paging; included in the data export (D-028). Not built: highlights painted on the lesson text, free notes outside lessons (Research Lab), concept links. Signed-in pages not screenshot-reviewed; the UI is, at `/design/notes`. |
| F14 | Gap detection + Next Best Action | 2b | ⚠ | 9 unit (prerequisite walk, gap kinds and thresholds, ranking scenarios, determinism, deadline pressure) + 3 service db tests (first lesson, weak prerequisite ahead of the lesson and the module test, log written once per ranking, server-only and private log, ownership) + schema/export coverage; e2e + axe on `/design/next-moves` | "Your next move" on the path page and on Home: one action with a plain reason from the learner's own results and up to three alternatives (continue a lesson, review due cards, revisit a weak prerequisite of the next lesson, practise a weak concept, take a finished module's test) (D-031). Gaps re-estimated for today on each view. Ranked sets logged with their features for tuning. Not built: diagnostic, explore and project actions, misconception gaps, dismissing a suggestion, recording whether it was followed. Signed-in pages not screenshot-reviewed; the component is, at `/design/next-moves`. |
| F15 | Learning Home | 2b | ⚠ | 3 unit (time-zone days, rolling week, streak) + 4 service db tests (empty home, reading and finished lessons on the learner's own day, resume and path progress, streak on/off, server-only private study days) + schema/export coverage; e2e + axe (light/dark) on `/design/home` | Home shows the next move for the focus path, the lesson in progress, the last 7 days against the weekly target (meter, minutes per day, with a table for screen readers), days studied, a streak when gamification is on, cards reviewed, lessons finished, due flashcards across paths and the active paths with progress (D-032). Not built: widget show/hide/reorder, daily objectives, assessment deadlines, retention indicator, mastery summary, milestones. Study time starts counting from this release (no backfill). Signed-in Home not screenshot-reviewed; the panels are, at `/design/home`. |
| R1 | Research Lab: notebooks and sources | 3 | ⚠ | 12 unit (file types, normalising, PDF paragraphs, scanned detection, offsets, pages, chunk sizes, overlap, headings, reader parts) + 5 extraction (PDF pages and title, scanned and damaged PDFs, Word headings, Markdown, non-UTF-8) + 7 service db tests (notebook CRUD and ownership, PDF upload to reader passage, pasted/Word/Markdown, failures explained and retried, limits, no storage, removal with purge fallback) + schema/RLS/export coverage; e2e + axe (light/dark, desktop/mobile) on `/design/research` | Notebooks (create, edit, delete); add PDF, Word (.docx), text and Markdown files (drag and drop or picker, sent straight to private Storage with progress) or pasted text; live processing status; clear reasons for files that can't be used, with retry; reader that shows one page or section of the extracted text, an outline, and opens at a highlighted passage (`?at=&len=`); download of the original; removal of sources and notebooks with their files; export of notebooks, texts and chunk offsets; limits from D-033 (D-034). Not built: search (R2), questions and citations (R3), study materials (R4), web pages, tags and collections (R6). **Not verified against real Supabase Storage** (no Storage in the build sandbox or CI): uploads, signed links and purges are covered with an in-memory store. Signed-in pages not screenshot-reviewed; the screens are, at `/design/research`. |
| R2 | Research Lab: search | 3 | ⚠ | 10 unit (rank fusion, search words, stemming, snippets and offsets, embedding batches) + 6 Voyage client (request shape, order, retries, key errors, bad vectors, cost) + 8 db (indexing after ingest and billing, backfill, budget stop, word search with highlights and link offsets, meaning-only matches, fallbacks, validation and privacy, ready sources only) + schema; e2e + axe (light/dark, desktop/mobile) on `/design/research?view=search…`; one live Voyage call checked | Search box on a notebook: matches words (Postgres full-text, English) and meaning (Voyage embeddings), fused; results show source, page, section path and a highlighted snippet that opens the source at that passage; says when it is matching words only and why (no key, not indexed yet, budget, service down); passages are indexed by a background job billed through the AI ledger, with a start-up backfill (D-035). Not built: search across notebooks, filters by source, an indexing status per source. A Voyage account without a payment method is limited to 3 requests and 10K tokens a minute: indexing still finishes through retries, but a large source then takes many minutes, and searches by meaning can fall back to words. Signed-in pages not screenshot-reviewed; the screens are. |
| R3 | Research Lab: grounded questions | 3 | ⚠ | 10 unit (sentence blocks and offsets, citation checks, answer assembly, defused markers, dropped and unconfirmed claims, follow-up retrieval, modes) + 2 adapter (citations stream, aborts) + 5 db (cited answer stored with offsets, failed citations dropped, stopped answers, refusal with no passages, export and clearing) + schema and RLS; e2e + axe on `/design/research?view=ask…` (answer with chips, streaming with a mocked stream, refusal, clearing, disabled states) | "Ask your sources" on a notebook: questions in five modes (ask, summarise, compare, contradictions, key concepts) answered by Claude from the notebook's passages only, streamed; each claim carries a numbered chip that opens the source at the cited sentences, with a sources list under the answer; citations that don't match the text are dropped and the claim marked "?"; general knowledge only in a muted "Beyond your sources" paragraph; refuses without calling Claude when nothing matches; feedback, clear conversation, export (D-036). Not tried against the live Claude API in this environment (no key here): the citation mapping follows the documented `search_result_location` shape and is tested with a fake model. Not built: saving answers as notes, answers across notebooks, regenerate. |
| R4a | Research Lab: study materials | 3 | ⚠ | 5 unit (kinds match the prompt, reading estimate and cap, default source choice, titles, request with focus as data) + 4 db (whole sources sent as contiguous passages that join back into the text, checked citations with offsets, ledger, failure and retry, request checks, edit and RLS, export, removed sources) + drift; e2e + axe on `/design/research?view=material…` (choosing kind and sources against the cap, list states, reading with citations, editor, delete dialog, mind map branches, writing and failed states) | *Study materials* on a notebook: eight kinds (summary, study guide, glossary, outline, comparison, revision sheet, discussion questions, mind map) written in the background from the chosen sources read whole (up to about 200 pages), with an optional focus; the page shows the text as it is written, then numbered citation chips and a sources list; uncheckable citations dropped and marked; rename, edit the Markdown, delete, retry a failed one; mind maps drawn as a diagram; export (D-037). Not tried against the live Claude API here (no key): tested with a fake model. Not built: regenerate, printing or downloading a material. |
| R4b | Research Lab: flashcards and quizzes from sources | 3 | ⚠ | 8 unit (quote location with folded case, spacing and marks; ellipses and short quotes refused; card and quiz normalisation dropping ungrounded items and repeats; flawed questions dropped) + 3 db (cards: idempotent request, cached context and focus, grounded offsets, decks and review queue, review without a path and no learner evidence, edit and suspend, source removal keeps the quote, export, notebook delete cascade; request checks; quiz: repair round, passage hidden until answered, no evidence, export) + drift; e2e + axe on `/design/research?view=practice…`, `/design/flashcards?view=review-source`, `/design/assessment?state=source` | *Cards and quizzes* on a notebook: choose flashcards (about 20) or a quiz (10 questions), the sources (read whole, up to about 200 pages) and an optional focus; written in the background with live progress or a plain failure message. Every card and question quotes the passage it came from, checked against the source, with *Open at this passage*. Cards join the daily review queue as decks under *From your sources* and can be reviewed per notebook; quizzes use the F10 quiz page, showing the passage after each answer (D-038). Not tried against the live Claude API here (no key): tested with a fake model. Limitations: no learner-model credit for cards or questions from sources; within one set, new cards come in id order. |
| R5 | Research Lab: a course from a notebook | 3 | ⚠ | 7 unit (passage checks: numbers that don't exist, none, cap, exercises inheriting, coverage unless focused; request schema; citation markers stripped) + 2 prompt + 2 db (request checks and one course at a time; design with a repair round; draft path with the notebook and each lesson's passages, private to its owner; lesson written from its passages with one checked citation kept and an altered one dropped; source removal keeps the quote, drops passages, and falls back to normal writing; export; notebook delete keeps the course; a design that stays inconsistent fails with nothing saved) + drift; e2e + axe on `/design/research?view=course…`, `/design/lesson?view=cited` | *Make a course* on a notebook: choose sources (read whole, up to about 200 pages), current and target level and an optional focus; the plan is prepared in the background, then reviewed and accepted like any path, which shows the notebook it came from. Each lesson is written from the passages the plan gave it, with numbered citation chips that open the source at the passage, a *Sources* list, and extra explanation set apart as *Beyond your sources* (D-040). Not tried against the live Claude API here (no key): tested with a fake model. Limitations: concepts aren't linked to existing ones; no regeneration when sources change. |
| I1 | Full intelligence & analytics | 4 | ⬜ | | |
| S1 | Mastery Studio & portfolio | 5 | ⬜ | | |
| E1 | Knowledge graph UI, audio, community, educators | 6 | ⬜ | | |
| X1 | Production readiness | 7 | ⬜ | | |

## How to verify Phase 1 locally
1. `supabase start`, copy keys into `apps/web/.env.local` (see README).
2. `pnpm dev`, sign in with a magic link (emails appear in Mailpit at http://127.0.0.1:54324).
3. Complete onboarding, add/edit/pause/delete a goal, change preferences, export and delete the account.
4. With `ANTHROPIC_API_KEY` set, use "Draft my goal" on the goal form, then check the `ai_requests` row.

## How to verify Phase 2A locally
1. As for Phase 1, plus `ANTHROPIC_API_KEY` in `apps/web/.env.local`. `pnpm dev` starts the web app and the worker.
2. Open Subjects, pick one, choose "Plan a path" (or "Plan a path" on a goal). Submit the form.
3. Watch the progress page; cancel works while the request is still queued. When it finishes, the draft opens.
4. Rename, reorder and remove a module and a lesson; edit the path title. Start the path; edits are then locked.
5. Stop the worker mid-generation and restart it: the job is reclaimed after the lock timeout and retried.

## How to verify F8 locally
1. With a started path (Phase 2A steps), open a lesson from the path page or Home. The text appears
   within a few seconds and keeps growing; the page switches to the finished lesson when it's done.
2. Check math, code and callouts render; open a "Check yourself" answer.
3. Rewrite the lesson ("Simpler"): the old version stays until the new one replaces it.
4. Change Reading settings; scroll halfway, leave, come back: "Continue where you left off" appears.
5. Mark lessons as read; the path page and Home show progress, and the last one completes the path.

## How to verify F12 locally
1. Open a written lesson and choose **Ask the tutor**. Pick a suggested question: the answer streams in.
2. Switch to Socratic and ask for the answer to a self-check: the tutor asks a guiding question instead.
3. Select a sentence in the lesson while the panel is open, then ask "What does this mean?".
4. Ask a long question and press Stop: the partial answer stays, marked as stopped.
5. Reload: the conversation is still there. Rate an answer, then clear the conversation.

## How to verify F10 locally
1. Open a written lesson and choose **Make a 5-question quiz** under "Check your understanding". Progress shows while it's written.
2. Take the quiz: each answer shows right or wrong, why, and (for short answers) which points you covered.
3. Finish: the result shows your score by topic. Retake it, or ask for new questions.
4. On the path page, make a module test once at least one lesson in the module is written.

## How to verify F13 locally
1. Open a written lesson, select a sentence and choose **Add note**: the note form opens under the lesson, quoting it. Save.
2. Edit the note, then delete it (you're asked first).
3. Scroll to a section and choose **Bookmark**; the section name appears beside it and links back.
4. Open **Notes** in the navigation: the bookmark and your notes are listed. Search for a word from a note.

## How to verify F9 locally
1. Take a lesson quiz and answer most questions correctly.
2. Open the path: "What you know" counts the concepts practised. Choose **See each concept**: each shows its state and the reason ("Proficient: 4 of your last 5 answers were right…").
3. Retake the same quiz straight away: the estimate barely moves (quick retakes count for a quarter).

## How to verify F11 locally
1. Open a written lesson and choose **Make cards from this lesson** under "Flashcards". Progress shows while they're written; then **Show all 8 cards**.
2. Choose **Add a card**, switch to **Fill in the gap**, and write `The {{median}} is the middle value.`
3. Open **Flashcards** in the navigation: the path shows its new cards. Choose **Review all**.
4. Press Space to show the answer and 3 (Good): a new card comes back after its 10-minute learning step, still in the session. Finish and check the next due time.
5. On the path's "What you know", the concepts from the AI cards now count flashcard practice.

## How to verify F14 locally
1. Start a path: the path page shows **Your next move**, *Start "…"* for the first lesson. Home shows the same for your focus path.
2. Read the first lesson, then answer its quiz badly (at least two wrong). If the next lesson builds on its concepts, the next move becomes *Revisit …* with the score in the reason; otherwise *Practise …* appears among the alternatives.
3. Mark every lesson of a module read: *Take the … test* appears until you score 70% or more.
4. With cards due, *Review N due cards* appears; with about 20 or more it comes first.
5. In the database, `recommendations` has one row per action shown, with its features, and refreshing the page doesn't add more.

## How to verify F15 locally
1. Open Home after onboarding: the week reads 0 of your weekly target and explains what will appear; Flashcards says there are no cards yet.
2. Read a lesson for a few minutes and leave halfway: Home shows **Pick up where you left off** with how much is left (unless the next move already points there), and today's column grows.
3. Review a few flashcards and answer a quiz: cards reviewed and the day's minutes go up; with gamification on, the streak shows 1 day.
4. Mark the lesson read: lessons finished goes up once, and the path's progress bar moves.

## How to verify R1 locally
Needs `supabase start` (Storage) and the worker running with `SUPABASE_SERVICE_ROLE_KEY` (it reads the URL from `NEXT_PUBLIC_SUPABASE_URL` in `apps/web/.env.local`, or `SUPABASE_URL`).
1. Open **Research**, make a notebook, and drop in a PDF with text, a .docx and a .md file: each shows upload progress, then *Waiting to be processed*, the processing stage, and finally its pages or words.
2. Upload a scanned PDF (or rename a .txt to .pdf): it shows *Not added* with the reason and a *Try again* button.
3. Open a ready source: one page (PDF) or section at a time, the contents list for documents with headings, and *Download original*.
4. Add `?at=<char_start>&len=200` from a row in `document_chunks` to the source URL: the passage is highlighted and scrolled into view.
5. Remove a source and delete the notebook: the files disappear from the `sources` bucket in Supabase Studio.

## How to verify R2 locally
Needs R1's setup plus `VOYAGE_API_KEY` in `apps/web/.env.local` and in the worker's environment.
1. Add two sources on different topics and wait until both are ready; the worker log shows `source.embed` jobs succeed, and `select count(*) from document_chunks where embedding is null` reaches 0.
2. Search for a word that appears in one source: results show it highlighted, with the page and section, labelled *Matches your words*.
3. Search with a question that uses none of the source's words (for example *how do fluids pass through cell walls* for notes on osmosis): the right passage appears, labelled *Close in meaning*.
4. Choose *Open at this passage*: the source opens with that snippet highlighted.
5. Remove `VOYAGE_API_KEY` from the web app and restart it: searches still work and say *Matching words only*.

## How to verify R3 locally
Needs R2's setup plus `ANTHROPIC_API_KEY` in `apps/web/.env.local`.
1. Open a notebook with a ready source and choose *Ask your sources*.
2. Ask something the source answers: the answer streams, then numbered chips appear after its sentences and a *Sources* list under it. Choose a chip: the source opens with the cited sentences highlighted.
3. Ask something unrelated to the sources (for example *who won the 1998 World Cup* in a biology notebook): either it is refused before answering, or the answer says *Your sources don’t cover this.*, with any general knowledge in a muted *Beyond your sources* paragraph.
4. Try *Compare sources* with two sources: chips from both appear.
5. Press *Stop* while an answer streams: it is kept as stopped, without citations. Reload: the conversation is still there. *Clear conversation* removes it.
6. In SQL, `select * from research_citations` shows each citation's `char_start`/`char_end`, and `substring` of `source_texts.text` at those offsets equals its `quote`.

## How to verify R4a locally
Needs R3's setup and the worker running.
1. Open a notebook with ready sources and choose *Study materials*. The sources are ticked and the page estimate updates as you change them; ticking more than about 200 pages disables *Make*.
2. Make a summary with a focus: the material page shows progress and the text as it is written, then reloads with citation chips and the *Sources* list. Each chip opens the source at the cited sentences.
3. Make a mind map: it is drawn as the central topic over branch cards.
4. *Edit* the material, delete one citation marker and add a sentence: after saving it shows *Edited*, the deleted chip is gone and the others still link.
5. Stop the worker, make a material, then start it again: the page picks up the writing. With a wrong `ANTHROPIC_API_KEY` the material shows *This material couldn’t be made* and *Try again* works once the key is fixed.
6. Delete the material; the notebook's sources stay.

## How to verify R4b locally
Needs R4a's setup and the worker running.
1. Open a notebook with ready sources and choose *Cards and quizzes*. Choose *Flashcards*, keep the sources ticked, add a focus and press *Make flashcards*: the Flashcards section shows progress, then the cards, each with *From …, page …*, a quote and *Open at this passage*, which opens the source with that quote highlighted.
2. Open *Flashcards*: the notebook appears under *From your sources*. *Review these cards* reviews only this notebook; after revealing a card its passage is shown. In SQL, `card_reviews.path_id` is null and `mastery_evidence` gains no rows.
3. Choose *Quiz* and make one: it opens on the usual quiz page with the notebook in the breadcrumb. After each answer, the passage it came from is shown.
4. Remove a source from the notebook: its cards and questions keep their quote, with *This source was removed from the notebook.*
5. Delete the notebook: its cards, quizzes and review history go with it.

## How to verify R5 locally
Needs R4a's setup and the worker running.
1. Open a notebook with ready sources and choose *Make a course*. Keep the sources ticked, set the levels, optionally add a focus and press *Plan the course*: the progress page reads *Preparing your course*, then opens the draft plan, which says *Taught from your notebook …*.
2. Accept the plan and open the first lesson: it says *From your notebook …* and *Written with AI from your sources*; numbered chips open the source at the cited passage, *Sources* lists each quote, and any added explanation sits in a *Beyond your sources* paragraph. In SQL, `lesson_passages` holds each lesson's passages and `lesson_citations` the checked citations.
3. The notebook's *Make a course* page lists the course. While a course or path is being prepared, *Plan the course* is off and says why.
4. Remove a source: written lessons keep their quotes, with *This source was removed from the notebook.*; a lesson whose passages are all gone is written like any other lesson. Delete the notebook: the course keeps working.

## Known gaps
- Signed-in Playwright flows and screenshots (need Supabase Auth in CI: `supabase start` + Mailpit).
- Toast and Tabs components.
- Queued data export (D-020).
