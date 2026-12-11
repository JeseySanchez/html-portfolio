import type { NotebooksView, NotebookView, ReaderView, ResearchConversationView, SearchResponse, SearchResult } from '@lumen/core';
import { buildSnippet, queryTerms } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { AskBody } from '@/components/research/ask-body';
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

const QUERY = 'how does water cross a membrane';
const PASSAGES: { source: number; title: string; kind: SearchResult['sourceKind']; page: number | null; path: string[]; text: string; matchedBy: SearchResult['matchedBy'] }[] = [
  { source: 13, title: 'Osmosis, in my own words', kind: 'text', page: null, path: [], matchedBy: ['words', 'meaning'], text: 'Osmosis is just water moving across a membrane that lets water through but not the stuff dissolved in it. Water goes towards the side that has more dissolved stuff, until both sides are balanced or the pressure stops it.' },
  { source: 11, title: 'Molecular biology of the cell, chapter 11', kind: 'pdf', page: 14, path: ['Membrane transport', 'Osmosis'], matchedBy: ['words', 'meaning'], text: TEXT.slice(TEXT.indexOf('Osmosis is')) },
  { source: 11, title: 'Molecular biology of the cell, chapter 11', kind: 'pdf', page: 13, path: ['Membrane transport', 'Aquaporins'], matchedBy: ['meaning'], text: 'Aquaporins are channel proteins that let H₂O molecules through in single file at a very high rate, while blocking ions, including protons. Kidney cells and plant root cells are especially rich in them.' },
  { source: 12, title: 'Week 3 lecture notes', kind: 'docx', page: null, path: ['Passive transport'], matchedBy: ['words'], text: 'Simple diffusion needs no protein: oxygen, carbon dioxide and other small nonpolar molecules dissolve in the bilayer and cross it down their gradient. Larger or charged molecules, including most sugars and all ions, cannot cross a pure lipid membrane at a useful rate.' },
];
const terms = queryTerms(QUERY);
const searchResults: SearchResult[] = PASSAGES.map((p, i) => {
  const snippet = buildSnippet(p.text, p.matchedBy.includes('words') ? terms : []);
  return { chunkId: id(100 + i), sourceId: id(p.source), sourceTitle: p.title, sourceKind: p.kind, pageStart: p.page, pageEnd: p.page, headingPath: p.path, snippet, at: 1200 * i + snippet.start, len: snippet.text.length, matchedBy: p.matchedBy };
});
const hybrid: SearchResponse = { query: QUERY, results: searchResults, coverage: { total: 61, embedded: 61 }, meaning: { used: true, note: null } };
const wordsOnly: SearchResponse = {
  query: QUERY,
  results: searchResults.filter((r) => r.matchedBy.includes('words')).map((r) => ({ ...r, matchedBy: ['words'] })),
  coverage: { total: 61, embedded: 0 },
  meaning: { used: false, note: 'not_configured' },
};
const OSMOSIS = TEXT.slice(TEXT.indexOf('Osmosis is'));
const cite = (ordinal: number, sourceId: string | null, sourceTitle: string, page: number | null, quote: string, at: number) => ({ ordinal, sourceId, sourceTitle, pageStart: page, pageEnd: page, at, len: quote.length, quote });
const conversation: ResearchConversationView = {
  notebook: { id: id(1), title: 'Cell biology' },
  available: true,
  hasReadySources: true,
  full: false,
  messages: [
    { id: id(201), role: 'user', mode: 'ask', content: 'How does water get across a cell membrane?', status: 'complete', feedback: null, citations: [], dropped: 0 },
    {
      id: id(202),
      role: 'assistant',
      mode: 'ask',
      status: 'complete',
      feedback: 1,
      dropped: 1,
      content: [
        'Water crosses mainly by **osmosis**: it moves through a selectively permeable membrane from the side with fewer dissolved particles to the side with more [[1]]. That is why a cell in pure water swells and one in very salty water shrinks [[2]].',
        '',
        'Much of that water passes through **aquaporins**, channel proteins that let water through in single file while blocking ions [[3]]. Kidney cells are especially rich in them [[?]]',
        '',
        'Beyond your sources: aquaporins were discovered by Peter Agre, who shared the 2003 Nobel Prize in Chemistry for the work.',
      ].join('\n'),
      citations: [
        cite(1, id(11), 'Molecular biology of the cell, chapter 11', 14, OSMOSIS.slice(0, OSMOSIS.indexOf(' A cell')), 30_000 + TEXT.indexOf('Osmosis is')),
        cite(2, id(13), 'Osmosis, in my own words', null, 'Water goes towards the side that has more dissolved stuff, until both sides are balanced or the pressure stops it.', 112),
        cite(3, null, 'Membrane transport slides', 4, 'Aquaporins are channel proteins that let H₂O molecules through in single file at a very high rate, while blocking ions.', 0),
      ],
    },
    { id: id(203), role: 'user', mode: 'compare', content: 'Compare simple diffusion and active transport.', status: 'complete', feedback: null, citations: [], dropped: 0 },
  ],
};
const streaming: ResearchConversationView = {
  ...conversation,
  messages: [
    ...conversation.messages,
    { id: id(204), role: 'assistant', mode: 'compare', status: 'streaming', feedback: null, citations: [], dropped: 0, content: 'Both move solutes across the membrane, but they differ in what drives them.\n\n**Simple diffusion** needs no protein and no energy: small nonpolar molecules dissolve in the bilayer and' },
  ],
};
const emptyConversation: ResearchConversationView = { ...conversation, messages: [] };
const readyOnly = { ...notebook, sources: notebook.sources.filter((s) => s.status !== 'processing') };

/**
 * Research Lab screens on fixed data, for visual, accessibility and interaction review:
 * ?view=list (default), ?view=empty, ?view=notebook, ?view=reader, ?view=processing, and search:
 * ?view=search, ?view=search-words, ?view=search-none, ?view=search-error, and questions:
 * ?view=ask, ?view=ask-streaming, ?view=ask-empty, ?view=ask-no-sources, ?view=ask-unavailable, ?view=ask-full.
 * Not served in production; buttons call the real server actions, which refuse a signed-out visitor.
 */
export default async function ResearchDesignPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const { view } = await searchParams;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      {view === 'ask' ? (
        <AskBody view={conversation} />
      ) : view === 'ask-streaming' ? (
        <AskBody view={streaming} />
      ) : view === 'ask-empty' ? (
        <AskBody view={emptyConversation} />
      ) : view === 'ask-no-sources' ? (
        <AskBody view={{ ...emptyConversation, hasReadySources: false }} />
      ) : view === 'ask-unavailable' ? (
        <AskBody view={{ ...emptyConversation, available: false }} />
      ) : view === 'ask-full' ? (
        <AskBody view={{ ...conversation, full: true }} />
      ) : view === 'notebook' ? (
        <NotebookBody view={readyOnly} />
      ) : view === 'search' ? (
        <NotebookBody view={readyOnly} search={{ query: QUERY, response: hybrid, error: null }} />
      ) : view === 'search-words' ? (
        <NotebookBody view={readyOnly} search={{ query: QUERY, response: wordsOnly, error: null }} />
      ) : view === 'search-none' ? (
        <NotebookBody view={readyOnly} search={{ query: 'mitochondrial DNA', response: { query: 'mitochondrial DNA', results: [], coverage: { total: 61, embedded: 61 }, meaning: { used: true, note: null } }, error: null }} />
      ) : view === 'search-error' ? (
        <NotebookBody view={readyOnly} search={{ query: 'osmosis', response: null, error: 'That’s a lot of searches in a short time. Wait a minute, then search again.' }} />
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
