// Browser helpers for finding where the learner is in a lesson (sections are the h2/h3 headings,
// which carry ids from rehypeHeadingIds).

export type SectionRef = { sectionId: string; sectionTitle: string };

const headings = (article: HTMLElement) => Array.from(article.querySelectorAll<HTMLElement>('h2[id], h3[id]'));
const ref = (h: HTMLElement | undefined): SectionRef | null => (h ? { sectionId: h.id, sectionTitle: (h.textContent ?? '').replace(/\s+/g, ' ').trim() } : null);

/** The section being read: the last heading above the top fifth of the viewport. */
export function sectionInView(articleId: string): SectionRef | null {
  const article = document.getElementById(articleId);
  if (!article) return null;
  const line = window.innerHeight * 0.2;
  return ref(headings(article).filter((h) => h.getBoundingClientRect().top <= line).at(-1));
}

/** The section a node is in: the last heading before it in the document. */
export function sectionOf(articleId: string, node: Node): SectionRef | null {
  const article = document.getElementById(articleId);
  if (!article) return null;
  return ref(headings(article).filter((h) => h === node || h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1));
}

/** Text the learner selected inside the lesson, with its section; null when nothing is selected there. */
export function lessonSelection(articleId: string): { quote: string; section: SectionRef | null } | null {
  const selection = window.getSelection();
  const article = document.getElementById(articleId);
  if (!selection || selection.isCollapsed || !article || !selection.anchorNode || !article.contains(selection.anchorNode)) return null;
  const quote = selection.toString().replace(/\s+/g, ' ').trim();
  if (!quote) return null;
  return { quote: quote.length > 1000 ? `${quote.slice(0, 999)}…` : quote, section: sectionOf(articleId, selection.anchorNode) };
}

/** Lets the toolbar's "Add note" open the notes composer further down the page. */
export const ADD_NOTE_EVENT = 'lumen:add-note';
export type AddNoteDetail = { quote: string | null; section: SectionRef | null };
