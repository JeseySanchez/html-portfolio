import type { MaterialsPanelView, MaterialView, PracticePanelView, CoursePanelView, SourceCardView, NotebooksView, NotebookView, ReaderView, ResearchConversationView, SearchResponse, SearchResult } from '@lumen/core';
import { buildSnippet, queryTerms } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { AskBody } from '@/components/research/ask-body';
import { MaterialBody } from '@/components/research/material-body';
import { MaterialsBody } from '@/components/research/materials-body';
import { NotebookBody } from '@/components/research/notebook-body';
import { NotebookList } from '@/components/research/notebook-list';
import { CourseBody } from '@/components/research/course-body';
import { PracticeBody } from '@/components/research/practice-body';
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

const materialsPanel: MaterialsPanelView = {
  notebook: { id: id(1), title: 'Cell biology' },
  available: true,
  sources: [
    { id: id(11), title: 'Molecular biology of the cell, chapter 11', chars: 180_000, pages: 90 },
    { id: id(12), title: 'Week 3 lecture notes', chars: 19_000, pages: 10 },
    { id: id(13), title: 'Osmosis, in my own words', chars: 4_100, pages: 2 },
  ],
  defaultSourceIds: [id(11), id(12), id(13)],
  room: 47,
  cap: { chars: 400_000, pages: 200 },
  materials: [
    { id: id(301), kind: 'summary', kindLabel: 'Summary', title: 'Summary: Cell biology', state: 'ready', sourceCount: 3, edited: true, createdAt: '2026-12-22T10:00:00.000Z' },
    { id: id(302), kind: 'mind_map', kindLabel: 'Mind map', title: 'Mind map: Membrane transport', state: 'writing', sourceCount: 1, edited: false, createdAt: '2026-12-23T09:00:00.000Z' },
    { id: id(303), kind: 'glossary', kindLabel: 'Glossary', title: 'Glossary: Week 3 lecture notes', state: 'failed', sourceCount: 1, edited: false, createdAt: '2026-12-21T16:00:00.000Z' },
  ],
};
const bigNotebook: MaterialsPanelView = {
  ...materialsPanel,
  materials: [],
  sources: [...materialsPanel.sources, { id: id(16), title: 'Biochemistry textbook, part 2', chars: 330_000, pages: 165 }],
};
const NOW = new Date('2026-12-24T09:00:00Z');
const hoursFrom = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const quoteAt = (quote: string) => Math.max(0, TEXT.indexOf(quote));
const fromText = (quote: string, sourceId: string | null = id(11)) => ({ sourceId, sourceTitle: 'Molecular biology of the cell, chapter 11', pageStart: 612, pageEnd: 612, at: quoteAt(quote), len: quote.length, quote });
const sourceCards: SourceCardView[] = [
  {
    id: id(401),
    type: 'basic',
    front: 'What does active transport use that passive transport does not?',
    back: 'Energy, usually from ATP, to move solutes against their concentration gradient.',
    origin: 'ai',
    suspended: false,
    state: 'review',
    dueAt: hoursFrom(-3),
    createdAt: hoursFrom(-200),
    passage: fromText('Active transport uses energy'),
  },
  {
    id: id(402),
    type: 'cloze',
    front: '{{Osmosis}} is the movement of water across a selectively permeable membrane.',
    back: '',
    origin: 'ai',
    suspended: false,
    state: 'new',
    dueAt: NOW,
    createdAt: hoursFrom(-2),
    passage: fromText('Osmosis is'),
  },
  {
    id: id(403),
    type: 'basic',
    front: 'Which proteins let ions cross the membrane without using energy?',
    back: 'Channel proteins.',
    origin: 'ai',
    suspended: true,
    state: 'learning',
    dueAt: hoursFrom(30),
    createdAt: hoursFrom(-2),
    passage: { ...fromText('Active transport uses energy'), sourceId: null, sourceTitle: 'Old lecture handout' },
  },
];
const practicePanel: PracticePanelView = {
  notebook: { id: id(1), title: 'Cell biology' },
  available: true,
  sources: materialsPanel.sources,
  defaultSourceIds: materialsPanel.defaultSourceIds,
  cap: { chars: 400_000, pages: 200 },
  cards: sourceCards,
  cardCounts: { total: 3, due: 1, newCards: 1, suspended: 1 },
  newAllowanceUsed: 4,
  canMakeCards: true,
  quizzes: [
    { id: id(501), title: 'Check your understanding: Membrane transport', questionCount: 10, createdAt: hoursFrom(-30), attempts: 2, bestScore: 0.8, inProgress: false },
    { id: id(502), title: 'Osmosis and tonicity', questionCount: 9, createdAt: hoursFrom(-4), attempts: 0, bestScore: null, inProgress: true },
  ],
  canMakeQuiz: true,
  jobs: { cards: null, quiz: null },
  limits: { cardsPerSet: 20, quizQuestions: 10, maxCardSets: 10, maxQuizzes: 10 },
};
const practiceWriting: PracticePanelView = {
  ...practicePanel,
  cards: [],
  cardCounts: { total: 0, due: 0, newCards: 0, suspended: 0 },
  quizzes: [],
  jobs: {
    cards: { id: id(601), status: 'running', progress: 40, stage: 'Reading your sources', errorMessage: null },
    quiz: { id: id(602), status: 'failed', progress: 60, stage: null, errorMessage: 'We couldn’t write a good quiz from these sources this time. Please try again.' },
  },
};

const coursePanel: CoursePanelView = {
  notebook: { id: id(1), title: 'Cell biology' },
  available: true,
  sources: materialsPanel.sources,
  defaultSourceIds: materialsPanel.defaultSourceIds,
  cap: { chars: 400_000, pages: 200 },
  courses: [
    { id: id(701), title: 'How cells move water and solutes', status: 'active', lessonCount: 14, createdAt: hoursFrom(-200) },
    { id: id(702), title: 'Membrane proteins in depth', status: 'draft', lessonCount: 9, createdAt: hoursFrom(-3) },
  ],
  job: null,
  busy: false,
  limits: { focusMaxChars: 500 },
};
const courseDesigning: CoursePanelView = { ...coursePanel, courses: [], job: { id: id(801), status: 'running', progress: 35, stage: 'Reading your sources', errorMessage: null } };

const materialBase = {
  kind: 'summary' as const,
  kindLabel: 'Summary',
  title: 'Summary: Cell biology',
  focus: 'How things cross the membrane',
  edited: false,
  dropped: 0,
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
  sources: [
    { id: id(11), title: 'Molecular biology of the cell, chapter 11' },
    { id: id(12), title: 'Week 3 lecture notes' },
    { id: id(13), title: 'Osmosis, in my own words' },
  ],
  removedSources: 0,
};
const summary: MaterialView = {
  notebook: { id: id(1), title: 'Cell biology' },
  live: { state: 'ready' },
  material: {
    ...materialBase,
    id: id(301),
    dropped: 1,
    content: [
      'Cells exchange molecules with their surroundings all the time, and the membrane decides what crosses. Small nonpolar molecules dissolve in the bilayer and cross on their own [[1]]; almost everything else needs a protein [[2]].',
      '',
      '## Passive transport',
      '',
      '- **Simple diffusion**: oxygen and carbon dioxide cross down their gradient with no protein and no energy [[1]].',
      '- **Osmosis**: water moves toward the side with more dissolved particles, so a cell swells in pure water and shrinks in salty water [[3]][[4]].',
      '- **Channels** open pores that let specific ions through [[2]].',
      '',
      '## Active transport',
      '',
      'Active transport moves a solute *against* its gradient and needs energy, usually from ATP [[5]]. Pumps keep the cell’s ion balance this way [[?]]',
      '',
      'Beyond your sources: the sodium–potassium pump alone uses a large share of a resting cell’s ATP.',
    ].join('\n'),
  },
  citations: [
    cite(1, id(11), 'Molecular biology of the cell, chapter 11', 12, 'Small nonpolar molecules such as oxygen and carbon dioxide dissolve in the lipid bilayer and cross it by simple diffusion.', 30_000 + TEXT.indexOf('Small nonpolar')),
    cite(2, id(11), 'Molecular biology of the cell, chapter 11', 12, 'Transporters bind a specific solute and change shape to move it across, while channels form pores that let ions pass when they open.', 30_000 + TEXT.indexOf('Transporters bind')),
    cite(3, id(11), 'Molecular biology of the cell, chapter 11', 14, OSMOSIS.slice(0, OSMOSIS.indexOf(' A cell')), 30_000 + TEXT.indexOf('Osmosis is')),
    cite(4, id(13), 'Osmosis, in my own words', null, 'Water goes towards the side that has more dissolved stuff, until both sides are balanced or the pressure stops it.', 112),
    cite(5, id(12), 'Week 3 lecture notes', null, 'Active transport uses energy, usually from ATP, to move a solute against its concentration gradient.', 2_410),
  ],
};
const mindMap: MaterialView = {
  ...summary,
  citations: summary.citations.filter((c) => c.ordinal !== 4),
  material: {
    ...materialBase,
    id: id(304),
    kind: 'mind_map',
    kindLabel: 'Mind map',
    title: 'Mind map: Membrane transport',
    focus: null,
    sources: materialBase.sources.slice(0, 1),
    content: [
      '- Membrane transport',
      '  - Passive transport',
      '    - Simple diffusion of small molecules [[1]]',
      '    - Osmosis of water [[3]]',
      '    - Down the concentration gradient',
      '  - Protein helpers',
      '    - Transporters change shape [[2]]',
      '    - Channels form ion pores [[2]]',
      '  - Active transport',
      '    - Against the gradient [[5]]',
      '    - Powered by ATP [[5]]',
      '  - Effects on cells',
      '    - Swelling in pure water [[3]]',
      '    - Shrinking in salty water [[3]]',
    ].join('\n'),
  },
};
const writing: MaterialView = {
  ...summary,
  citations: [],
  live: { state: 'writing', progress: 46, stage: 'Writing', content: 'Cells exchange molecules with their surroundings all the time, and the membrane decides what crosses.\n\n## Passive transport\n\n- **Simple diffusion**: oxygen and carbon dioxide cross' },
  material: { ...summary.material, content: '' },
};
const failed: MaterialView = { ...writing, live: { state: 'failed', message: 'The AI service is busy right now. Try again in a few minutes.' } };
const readyOnly = { ...notebook, sources: notebook.sources.filter((s) => s.status !== 'processing') };

/**
 * Research Lab screens on fixed data, for visual, accessibility and interaction review:
 * ?view=list (default), ?view=empty, ?view=notebook, ?view=reader, ?view=processing, and search:
 * ?view=search, ?view=search-words, ?view=search-none, ?view=search-error, and questions:
 * ?view=ask, ?view=ask-streaming, ?view=ask-empty, ?view=ask-no-sources, ?view=ask-unavailable, ?view=ask-full, and study
 * materials: ?view=materials, ?view=materials-big, ?view=materials-none, ?view=material, ?view=material-mindmap,
 * ?view=material-writing, ?view=material-failed, and cards and quizzes: ?view=practice, ?view=practice-writing,
 * ?view=practice-none, ?view=practice-unavailable, and courses: ?view=course, ?view=course-designing, ?view=course-failed,
 * ?view=course-busy, ?view=course-none.
 * Not served in production; buttons call the real server actions, which refuse a signed-out visitor.
 */
export default async function ResearchDesignPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const { view } = await searchParams;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      {view === 'course' ? (
        <CourseBody view={coursePanel} />
      ) : view === 'course-designing' ? (
        <CourseBody view={courseDesigning} />
      ) : view === 'course-failed' ? (
        <CourseBody view={{ ...coursePanel, job: { id: id(802), status: 'failed', progress: 60, stage: null, errorMessage: 'We couldn’t build a consistent course from these sources. Try a narrower focus or different sources.' } }} />
      ) : view === 'course-busy' ? (
        <CourseBody view={{ ...coursePanel, busy: true }} />
      ) : view === 'course-none' ? (
        <CourseBody view={{ ...coursePanel, sources: [], defaultSourceIds: [], courses: [] }} />
      ) : view === 'practice' ? (
        <PracticeBody view={practicePanel} now={NOW.getTime()} />
      ) : view === 'practice-writing' ? (
        <PracticeBody view={practiceWriting} now={NOW.getTime()} />
      ) : view === 'practice-none' ? (
        <PracticeBody view={{ ...practicePanel, sources: [], defaultSourceIds: [], cards: [], quizzes: [], cardCounts: { total: 0, due: 0, newCards: 0, suspended: 0 } }} now={NOW.getTime()} />
      ) : view === 'practice-unavailable' ? (
        <PracticeBody view={{ ...practicePanel, available: false }} now={NOW.getTime()} />
      ) : view === 'materials' ? (
        <MaterialsBody view={materialsPanel} />
      ) : view === 'materials-big' ? (
        <MaterialsBody view={bigNotebook} />
      ) : view === 'materials-none' ? (
        <MaterialsBody view={{ ...materialsPanel, sources: [], defaultSourceIds: [], materials: [] }} />
      ) : view === 'material' ? (
        <MaterialBody view={summary} />
      ) : view === 'material-mindmap' ? (
        <MaterialBody view={mindMap} />
      ) : view === 'material-writing' ? (
        <MaterialBody view={writing} />
      ) : view === 'material-failed' ? (
        <MaterialBody view={failed} />
      ) : view === 'ask' ? (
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
