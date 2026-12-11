# Research Lab plan (Phase 3)

Status: **approved by the owner** (2026-12-19); decisions recorded in DECISIONS.md D-033. Builds on PRD §6.3, ARCHITECTURE §6.5, AI_SYSTEM §5
and DATABASE_SCHEMA §6. Decisions marked ⚠ need the owner's answer before the milestone that uses them.

## What the learner gets
A notebook per topic. They add their own material (PDFs, Word documents, text and Markdown files,
pasted text, later web pages), read it inside Lumen, search it, and ask questions that are answered
**from their sources, with every claim linked to the exact passage**. From a notebook they can make
study material (summaries, study guides, glossaries, flashcards, quizzes) and, finally, turn it into a
learning path whose lessons keep their citations.

## Milestones
Each milestone is shippable on its own and follows the same rules as the MVP features (tests, docs,
design-gallery page, e2e with axe, feature status).

| # | Milestone | Contents | AI cost |
|---|---|---|---|
| R1 ✅ | **Notebooks and sources** (built; D-034) | `notebooks`, `sources`, `document_chunks` (text only); private Storage bucket; upload with type sniffing and size caps; `source.ingest` job: extract (PDF, DOCX, TXT, MD, pasted text), normalise, chunk by headings/pages (~600 tokens, 10–15% overlap) with page and character offsets; status shown live (reusing the job-progress UI); source reader that opens at a page/offset; delete (with Storage purge); export. | None |
| R2 ✅ | **Search** (built; D-035) | Postgres full-text index on chunks, Voyage embeddings (pgvector, exact search within a notebook; HNSW later with cross-notebook search) and hybrid ranking (reciprocal rank fusion); search box in a notebook with highlighted passages that open the source there. Embedding runs as a `source.embed` job after ingest, in batches, recorded in the AI ledger; search falls back to words with a reason. | Embeddings only (small) |
| R3 ✅ | **Grounded Q&A** (built; D-036, in its own `research_messages` table) | Notebook chat, retrieval → Claude with search-result blocks and citations enabled; **citation validation** (each citation must map to a chunk sent in that request and its quoted text must appear in it, else dropped and the claim marked unsupported); claim tiers rendered (source-backed, general knowledge, uncertain); citation chips open the source at the passage; `citations` table. Modes: ask, summarise, compare, find contradictions, extract concepts. | Per question |
| R4 ✅ | **Study materials** (R4a built: D-037, in `study_materials`; R4b flashcards and quizzes from sources built: D-038, in the F10/F11 tables with a notebook scope and a checked passage instead of `source_chunk_id`) | `study_artifacts`: summary, study guide, glossary, outline, comparison table, revision sheet, discussion questions; editable and saved, keeping citations. Flashcards and quizzes from sources reuse F11/F10 (cards and questions get a `source_chunk_id`). Mind map as an outline rendered as a diagram. | Per artifact |
| R5 ✅ | **Research → Course** (built: D-040; each lesson written from the passages the course design gave it, with checked citations; concepts not yet linked to existing ones) | Notebook → draft learning path (the existing review/accept flow), lessons written from the sources with citations kept; concepts linked into the knowledge graph. | Like path + lesson generation |
| R6 | **Web pages and organising** | URL sources through a hardened fetcher (see ⚠ D), collections, tags, covers. | None |

Deferred to later phases as already planned: audio (P6), sharing notebooks (P6), OCR of scanned
documents unless chosen below (⚠ E).

## Decisions (answered 2026-12-19: A option 1, B standard limits, D later in R6, E explain without OCR)

### ⚠ A. How questions are answered: retrieval only, or whole documents for small notebooks
- **Option 1, retrieval for every question (recommended).** Always send the top ~12 passages (about
  8k tokens). One code path, a predictable cost per question, works the same at 1 or 500 sources.
  Weakness: questions about a whole document ("what is the overall argument?") depend on retrieval
  finding the right passages; R4 summaries cover that case by reading whole sources once.
- **Option 2, whole documents when the notebook is small** (say under ~50k tokens), retrieval above
  that. Better answers to whole-document questions; with prompt caching repeated questions are cheaper,
  but each first question in a session costs several times more, and there are two paths to test.

### ⚠ B. Upload limits (storage, extraction and embedding cost)
Recommended defaults, changeable later in config: **25 MB and 500 pages per file, 50 sources per
notebook, 1 GB of files per learner**, plus a daily ingest limit like the other AI features. Larger
limits raise storage cost (Supabase Storage) and embedding cost proportionally.

### C. Embedding model (already approved: Voyage AI, Q6)
Use Voyage's current general-purpose model at its default dimension, set in config. This needs a
Voyage API key in the worker's environment before R2 (never in the browser). Changing the model later
means re-embedding every chunk, which is cheap while there are few users.

### ⚠ D. Web pages: in R1 or later
Fetching URLs means the server fetches arbitrary addresses for a user, which needs protection against
requests to internal networks (SSRF), redirects, huge or slow responses and non-HTML content.
**Recommended: later (R6)**, so the first milestones stay focused on files the learner already has.

### ⚠ E. Scanned PDFs (pages that are images, with no text)
- **Recommended: detect and explain** ("This PDF has no text layer; export it with text, or paste the
  text"), no extra cost.
- Alternative: read scanned pages with Claude's PDF support, a per-page AI cost on every such upload.

## Security notes (unchanged from ARCHITECTURE §7)
Files are private (signed URLs, owner-only RLS), extraction runs only in the worker, nothing in a
source is executed, and source text is always passed to the model as document data, never as
instructions. Retrieval is filtered by notebook and, through RLS, by owner.

## Libraries to evaluate in R1 (added only if needed; MIT/Apache, maintained)
PDF text with page boundaries: `unpdf` (pdf.js). DOCX: `mammoth`. Markdown headings: the parser the
lesson renderer already uses. Each is checked for licence, size and Node 22 support before adding.
