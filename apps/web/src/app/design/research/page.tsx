import type { NotebooksView, NotebookView, ReaderView } from '@lumen/core';
import { notFound } from 'next/navigation';
import { NotebookBody } from '@/components/research/notebook-body';
import { NotebookList } from '@/components/research/notebook-list';
import { SourceBody } from '@/components/research/source-body';

export const metadata = { title: 'Research' };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MB = 1024 * 1024;

const notebooks: NotebooksView = {
  limit: 100,
  notebooks: [
    { id: id(1), title: 'Cell biology', description: 'Lecture notes and readings for BIO 101, autumn term.', sourceCount: 5, readyCount: 4, bytes: 18.4 * MB, updatedAt: '2026-12-19T10:00:00.000Z' },
    { id: id(2), title: 'History of the printing press', description: null, sourceCount: 1, readyCount: 1, bytes: 0.2 * MB, updatedAt: '2026-12-12T10:00:00.000Z' },
    { id: id(3), title: 'Spanish verbs', description: null, sourceCount: 0, readyCount: 0, bytes: 0, updatedAt: '2026-12-01T10:00:00.000Z' },
  ],
};

const base = { fileName: null, error: null, progress: null, stage: null, pages: null, words: null, chunks: null, emptyPages: null, createdAt: '2026-12-19T10:00:00.000Z' };
const notebook: NotebookView = {
  notebook: { id: id(1), title: 'Cell biology', description: 'Lecture notes and readings for BIO 101, autumn term.', updatedAt: '2026-12-19T10:00:00.000Z' },
  sources: [
    { ...base, id: id(11), kind: 'pdf', kindLabel: 'PDF', title: 'Molecular biology of the cell, chapter 11', fileName: 'mboc-ch11.pdf', bytes: 14.2 * MB, status: 'ready', pages: 38, words: 21480, chunks: 52, emptyPages: 2 },
    { ...base, id: id(12), kind: 'docx', kindLabel: 'Word document', title: 'Week 3 lecture notes', fileName: 'week-3.docx', bytes: 0.3 * MB, status: 'ready', words: 3120, chunks: 7 },
    { ...base, id: id(13), kind: 'text', kindLabel: 'Pasted text', title: 'Osmosis, in my own words', bytes: 4200, status: 'ready', words: 690, chunks: 2 },
    { ...base, id: id(14), kind: 'pdf', kindLabel: 'PDF', title: 'Membrane transport slides', fileName: 'slides.pdf', bytes: 3.8 * MB, status: 'processing', progress: 60, stage: 'Splitting into passages' },
    { ...base, id: id(15), kind: 'pdf', kindLabel: 'PDF', title: 'Scanned handout', fileName: 'handout.pdf', bytes: 2.1 * MB, status: 'failed', error: 'This PDF has no text layer: its pages are images, probably from a scanner. Export it again with text (or run it through OCR), or paste the text instead.' },
  ],
  limits: { sources: 50, fileBytes: 25 * MB, pages: 500, learnerBytes: 1024 * MB, pastedChars: 200_000 },
  usedBytes: 18.4 * MB,
  uploadsEnabled: true,
};

const TEXT = [
  'Membrane transport',
  'Cells constantly exchange molecules with their surroundings. Small nonpolar molecules such as oxygen and carbon dioxide dissolve in the lipid bilayer and cross it by simple diffusion.',
  'Most other molecules need help. Transporters bind a specific solute and change shape to move it across, while channels form pores that let ions pass when they open. Active transport uses energy, usually from ATP, to move a solute against its concentration gradient.',
  'Osmosis is the movement of water across a selectively permeable membrane, from the side with fewer dissolved particles to the side with more. A cell placed in pure water swells; in very salty water it shrinks.',
].join('\n\n');
const passage = TEXT.indexOf('Active transport uses energy');

const reader: ReaderView = {
  source: { id: id(11), title: 'Molecular biology of the cell, chapter 11', kind: 'pdf', kindLabel: 'PDF', fileName: 'mboc-ch11.pdf', bytes: 14.2 * MB, status: 'ready', pages: 38, words: 21480, chunks: 52, emptyPages: 2 },
  notebook: { id: id(1), title: 'Cell biology' },
  ready: true,
  parts: 38,
  index: 11,
  part: { page: 12, title: null, start: 30_000 },
  text: TEXT,
  highlight: { start: passage, end: passage + 'Active transport uses energy, usually from ATP, to move a solute against its concentration gradient.'.length },
  outline: [
    { title: 'Membrane structure', level: 1, part: 1 },
    { title: 'The lipid bilayer', level: 2, part: 3 },
    { title: 'Membrane transport', level: 1, part: 12 },
    { title: 'Osmosis', level: 2, part: 14 },
  ],
  paged: true,
};

/**
 * Research Lab screens on fixed data, for visual, accessibility and interaction review:
 * ?view=list (default), ?view=empty, ?view=notebook, ?view=reader, ?view=processing.
 * Not served in production; buttons call the real server actions, which refuse a signed-out visitor.
 */
export default async function ResearchDesignPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const { view } = await searchParams;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      {view === 'notebook' ? (
        <NotebookBody view={{ ...notebook, sources: notebook.sources.filter((s) => s.status !== 'processing') }} />
      ) : view === 'processing' ? (
        <NotebookBody view={notebook} />
      ) : view === 'reader' ? (
        <SourceBody view={reader} downloads={false} />
      ) : view === 'pending-reader' ? (
        <SourceBody view={{ source: { ...reader.source, status: 'processing' }, notebook: reader.notebook, ready: false }} downloads={false} />
      ) : (
        <>
          <header className="max-w-[68ch]">
            <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Research</h1>
            <p className="mt-2 text-ink-muted">Your notebooks: the material you bring, kept together by topic.</p>
          </header>
          <NotebookList view={view === 'empty' ? { ...notebooks, notebooks: [] } : notebooks} />
        </>
      )}
    </main>
  );
}
