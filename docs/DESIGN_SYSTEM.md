# Design System

Source: `packages/ui/src/styles.css` (tokens) and `packages/ui/src/*.tsx` (components).
Live gallery: `/design` (dev, or `LUMEN_DESIGN_GALLERY=true` in production).

## Direction
Lumen should feel like a well-kept study notebook: calm paper, clear ink, and one highlighter.
- **One bold gesture: the highlighter (`Mark`).** A hand-drawn yellow highlight marks the single most important
  thing on a screen (the current focus goal, the next action). Use it at most once per screen. It is never
  decoration.
- **Quiet everything else.** Hairline borders, restrained radius, no gradients, no drop-shadow cards.
- **Two typefaces with distinct jobs.** Schibsted Grotesk for interface text; Newsreader (serif) for reading
  (lessons, explanations, the highlighted sentence).

## Tokens
Defined as `--lm-*` CSS variables and exposed to Tailwind through `@theme inline` (`bg-paper`, `text-ink-muted`…).
In raw CSS or inline styles use `var(--lm-*)`: `--color-*` variables exist only when the stylesheet references them.

| Token | Light | Dark | Use |
|---|---|---|---|
| paper | #f6f8f6 | #14201f | Page background |
| ink | #172022 | #e6ecea | Body text |
| accent | #236a5a (verdigris) | #7cc9b3 | Primary actions, links, focus |
| mark | #f2d65a | #e2c34a | The highlighter only |
| danger / success | red / green | lighter tints | Status only, always paired with text |

Themes: `light`, `dark`, `system` (follows `prefers-color-scheme`), set from the learner's preferences on `<html data-theme>`.
Text size: `--lm-font-scale` (0.85–1.5) scales the root font size. Motion: `prefers-reduced-motion` or the
learner's "reduce motion" setting (`data-reduced-motion`) disables the highlight draw and dialog animations.

Radius: 6px for controls, 10px for panels. Type scale follows a 1.2 ratio; display text uses tight tracking.

## Components (`@lumen/ui`)
Button (primary, secondary, ghost, danger, link; `pending` state), Field (wires label, hint and error to the control
with `aria-describedby`/`aria-invalid`), Input, Textarea, Select, Checkbox, ChoiceGroup, Dialog, Sheet (non-modal side
panel: full screen on phones, a 27rem right column on large screens with the page reflowing beside it), Notice
(status/alert roles), Spinner, Skeleton, Badge, EmptyState, ErrorState, Mark.

## Rules
- Every async control has loading, success and error states; errors say what happened and what to do.
- Empty states invite the next action; they never show fake data.
- Contrast meets WCAG 2.2 AA in both themes (checked with axe in e2e).
- Visible focus ring (`--lm-focus`) on every interactive element.
- AI-generated content is labelled (`Badge tone="accent"`: "AI-assisted").

## Lesson reading surface (`.lm-lesson`)
- Body in Newsreader (serif) by default, 1.125rem, line height 1.7, measure 66ch; headings in the
  interface sans so structure scans quickly. The learner can switch to sans, change the measure
  (56 / 66 / 80ch), use relaxed spacing (1.95) and change the app-wide text size (Reading settings).
- Objectives sit above the lesson behind a highlighter-yellow rule: the brand mark, used once.
- Callouts are a coloured rule with a quiet label, never icons or boxes inside boxes: Note and Tip use
  the accent, Watch out uses danger, Example is neutral, Check yourself uses the highlighter yellow and
  hides its answer in a `<details>`.
- Code blocks: surface panel, Shiki light/dark themes following the app theme; tables scroll sideways in
  a focusable region on small screens. KaTeX display math scrolls rather than overflowing.
- Review page: `/design/lesson` (dev, or `LUMEN_DESIGN_GALLERY=true`), checked with axe in light and dark.

## Tutor panel
- A Sheet beside the lesson, so the learner can keep reading and select text to ask about. Escape closes
  it and returns focus to "Ask the tutor".
- Learner messages sit in a sunken bubble, right-aligned, with the quoted passage behind the
  highlighter rule and the mode in small type; tutor answers are plain prose (the lesson renderer at
  0.9375rem, sans) with no bubble, so long explanations read like the lesson.
- Modes are a row of radio chips above the box; the selected chip uses the accent fill.
- Review page: `/design/tutor` (dev, or `LUMEN_DESIGN_GALLERY=true`), checked with axe in light and dark.

## Quizzes and tests
- One question at a time in a single reading column (68ch); answered questions stay above it, so the
  page reads as a record of the attempt. Later questions are not shown until the current one is answered.
- Options are full-width labels with a native radio; the checked option takes the accent tint. After
  checking, the right option is green with a tick, a wrong choice red with a cross, and screen readers
  hear "your answer" / "correct answer" (colour is never the only signal).
- The verdict line, then "Why" (and "A strong answer" for short answers) in a sunken panel. Focus moves
  to the newest verdict and to the result once, for keyboard and screen-reader users.
- The result is a bordered panel: score, one sentence of advice, score by topic (weak topics in the
  danger colour) and Retake / New questions.
- Review page: `/design/assessment?state=start|progress|done`, checked with axe in light and dark.

## Notes and bookmarks
- "Add note" and "Bookmark" sit in the lesson toolbar beside the tutor. Bookmark is a toggle
  (`aria-pressed`); when set, the bookmarked section's name follows it as a link.
- Notes live under the lesson ("Your notes") as quiet cards: section and date in small type, the
  quoted passage behind the highlighter rule (`border-mark`, as in the tutor), then the note in the
  lesson's reading face. Edit happens in place; delete asks inline ("Delete this note? Delete / Keep it").
- The composer opens focused; Ctrl/⌘+Enter saves, Escape on an empty note closes it.
- The notes page lists bookmarks first, then a search form (`role="search"`) and the notes newest
  first, each linked to its lesson section; "Show older notes" pages on.
- Review page: `/design/notes` and `/design/notes?view=list` (`&empty=1` for empty states), checked
  with axe in light and dark.

## What you know (learner model)
- A concept's state is a word ("Practising", "Proficient", "Mastered", "Needs review") beside four
  small steps; the steps echo the word and are hidden from assistive tech. A drop uses the highlighter
  colour, never red: it means "review", not "lost".
- Each concept has one plain sentence saying why, and what it still needs, plus a link to its lesson.
- The path page shows counts and a proportion bar; the full list is one click away.
- Review page: `/design/understanding`, checked with axe in light and dark.

## Flashcards
- A review shows one card in a panel with a quiet header (state and the lesson it came from), the
  question in the reading serif, and the answer below a dashed rule once shown. Nothing else on the
  page competes with it; the only motion is the thin progress bar.
- Ratings are four equal buttons in a fixed order (Again, Hard, Good, Easy), each with the time until
  the card returns. Good is the filled default; Again turns red only on hover, never by default.
- Keyboard first: Space or Enter shows the answer, 1–4 rate; focus moves to the answer, then back to
  "Show answer".
- Cloze gaps and answers use the highlighter colour, so the same word marks the same place on both sides.
- Review page: `/design/flashcards` (`?view=lesson|decks|deck|review|empty`), checked with axe.


## Your next move
- One panel: a small "Your next move" label, the action as the largest line, then the reason in plain
  words from the learner's own results, then one filled button that names where it goes ("Go to the
  lesson", "Review cards"). Time is shown as "About N min."
- Up to three alternatives under "Or instead" as quiet links with their reason; no buttons, so the
  next move stays the only primary action on the page.
- On Home the panel is titled with the path's name under the page's own "Your next move" heading.
- Review page: `/design/next-moves` (`?view=gap|lesson|review|complete`), ranked by the real scorer, checked with axe.

## Learning Home
- Order: the next move, the lesson in progress (only when the next move points elsewhere), then the
  week and flashcards side by side (stacked on phones), then the paths. One filled button per panel at most.
- The week: one number large (minutes), the target beside it in muted text, a meter whose track is the
  accent's soft step, then minutes per day as columns in the accent (one series: no legend; at most
  24px wide, 4px rounded tops, square at the baseline; the value appears on hover and in a table for
  screen readers). Today is labelled "Today". With nothing yet, a sentence replaces the columns.
- Streaks are quiet facts, never alarms: "4 days, study today to keep it", hidden when gamification is off.
- Review page: `/design/home` (`?view=new` for a first visit), checked with axe in light and dark.

## Research Lab
- The notebook page is a list of sources with the "Add sources" panel beside it (below on phones). Each
  source row shows what it is (type, pages or words, size), then its state in one line: a small spinner
  with the stage while it is processed, the reason in the danger colour if it couldn't be added. Actions are
  icon buttons with accessible names; removal always asks first.
- The reader shows extracted text in the lesson reading style, one page or section at a time, with the
  pager above and below and the contents beside it (after the text on phones). A cited passage is a
  highlighter mark that is scrolled to and focused.
- Search sits under the notebook title, above the sources, once a source is ready. Results are a plain
  ruled list: source and place (page, section path) on one line, the snippet in reading size with the
  search words marked, then "Open at this passage" and what matched ("Matches your words", "Close in
  meaning"). Passages that matched by meaning only have no marks. One muted line under the heading says
  whether meaning was used, and if not, why. Errors are a notice in place of the results.
- "Ask your sources" is its own page under the notebook. The learner's turns sit to the right in a sunken
  panel labelled with the mode; answers are bordered panels in the reading style. A citation is a small
  numbered chip after the sentence it supports (accent tint; muted grey when the source was removed; a dashed
  "?" when the claim couldn't be confirmed). Under each finished answer: a *Sources* list (number, title and
  page, the quoted sentences, "Open at this passage"), a muted line when citations were dropped, and
  thumbs for feedback. "Beyond your sources:" paragraphs have a rule on the left and muted text. The modes
  are a row of pill radios above the question box; Enter sends, and Ask becomes Stop while streaming.
- *Study materials* is a page under the notebook: the "Make a study material" panel (kinds as a two-column
  radio grid with one-line descriptions, sources as checkboxes with their page counts, a live line saying how
  much will be read against the 200-page cap, an optional focus) beside the list of what exists, with a badge
  only for states that need attention (being written, didn't finish, edited). A material reads like a
  lesson, with the same citation chips and *Sources* list as answers. While it is written: a stage line, a
  thin progress bar and the text so far in muted ink. A mind map is a nested list drawn as the central topic
  over a grid of branch cards with an accent top rule and tree lines for sub-points.
- Review page: `/design/research` (`?view=empty|processing|notebook|reader|pending-reader|search|search-words|search-none|search-error|ask|ask-streaming|ask-empty|ask-no-sources|ask-unavailable|ask-full|materials|materials-big|materials-none|material|material-mindmap|material-writing|material-failed`),
  checked with axe in light and dark.

