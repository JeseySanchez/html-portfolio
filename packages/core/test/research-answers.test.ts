import { describe, expect, it } from 'vitest';
import {
  assembleAnswer,
  checkCitation,
  citableBlocks,
  defuseMarkers,
  passageTitle,
  retrievalQuery,
  stripMarkers,
  type SentPassage,
} from '../src/domain/research-answers';

const PASSAGE =
  'Osmosis is the movement of water across a membrane. It goes toward the side with more solute. A cell in pure water swells; in salty water it shrinks.\n\nActive transport uses energy from ATP. It moves solutes against their gradient.';

describe('citableBlocks', () => {
  it('splits into contiguous sentence blocks that rebuild the passage', () => {
    const blocks = citableBlocks(PASSAGE);
    expect(blocks.map((b) => b.text).join('')).toBe(PASSAGE);
    expect(blocks.map((b) => b.text.trim())).toEqual([
      'Osmosis is the movement of water across a membrane.',
      'It goes toward the side with more solute.',
      'A cell in pure water swells; in salty water it shrinks.',
      'Active transport uses energy from ATP.',
      'It moves solutes against their gradient.',
    ]);
    for (const b of blocks) expect(PASSAGE.slice(b.start, b.end)).toBe(b.text);
  });

  it('joins short pieces to the next sentence and does not split abbreviations before lower case', () => {
    const blocks = citableBlocks('Membrane transport\n\nCells exchange molecules, e.g. oxygen and water, with their surroundings all the time.');
    expect(blocks).toHaveLength(1);
  });

  it('caps the number of blocks for long passages', () => {
    const long = Array.from({ length: 100 }, (_, i) => `Sentence number ${i} is long enough to stand alone here.`).join(' ');
    const blocks = citableBlocks(long, 40);
    expect(blocks.length).toBeLessThanOrEqual(40);
    expect(blocks.map((b) => b.text).join('')).toBe(long);
    expect(citableBlocks('')).toEqual([]);
  });
});

const sent: SentPassage[] = [
  { chunkId: 'c1', sourceId: 's1', sourceTitle: 'Biology', pageStart: 12, pageEnd: 12, charStart: 1000, blocks: citableBlocks(PASSAGE) },
  { chunkId: 'c2', sourceId: 's2', sourceTitle: 'Notes', pageStart: null, pageEnd: null, charStart: 0, blocks: citableBlocks('Water always follows salt. That is the short version of osmosis.') },
];

describe('checkCitation', () => {
  it('maps a block range to offsets in the source', () => {
    const c = checkCitation({ resultIndex: 0, startBlock: 0, endBlock: 2, citedText: 'Osmosis is the movement of water across a membrane. It goes toward the side with more solute. ' }, sent);
    expect(c).toMatchObject({ chunkId: 'c1', sourceId: 's1', pageStart: 12, quote: 'Osmosis is the movement of water across a membrane. It goes toward the side with more solute.' });
    expect(PASSAGE.slice(c!.charStart - 1000, c!.charEnd - 1000)).toBe(c!.quote);
  });

  it('rejects citations to passages or blocks that were not sent, or with altered text', () => {
    expect(checkCitation({ resultIndex: 5, startBlock: 0, endBlock: 1, citedText: 'x' }, sent)).toBeNull();
    expect(checkCitation({ resultIndex: 0, startBlock: 3, endBlock: 9, citedText: 'x' }, sent)).toBeNull();
    expect(checkCitation({ resultIndex: 0, startBlock: 2, endBlock: 2, citedText: '' }, sent)).toBeNull();
    expect(checkCitation({ resultIndex: 0, startBlock: 0, endBlock: 1, citedText: 'Osmosis is the movement of salt across a membrane.' }, sent)).toBeNull();
    // Whitespace differences alone are fine.
    expect(checkCitation({ resultIndex: 1, startBlock: 0, endBlock: 1, citedText: 'Water always follows   salt.' }, sent)).not.toBeNull();
  });
});

describe('assembleAnswer', () => {
  it('numbers citations by first use, reuses numbers, and marks unsupported claims', () => {
    const { content, citations, dropped } = assembleAnswer(
      [
        { text: 'Osmosis moves water across a membrane', citations: [{ resultIndex: 0, startBlock: 0, endBlock: 1, citedText: sent[0]!.blocks[0]!.text }] },
        { text: ', toward more solute.\n\n', citations: [{ resultIndex: 0, startBlock: 1, endBlock: 2, citedText: sent[0]!.blocks[1]!.text }, { resultIndex: 1, startBlock: 0, endBlock: 1, citedText: sent[1]!.blocks[0]!.text }] },
        { text: 'In short, water follows salt.', citations: [{ resultIndex: 1, startBlock: 0, endBlock: 1, citedText: sent[1]!.blocks[0]!.text }] },
        { text: ' Cells never shrink.', citations: [{ resultIndex: 0, startBlock: 0, endBlock: 1, citedText: 'Cells never shrink.' }] },
        { text: '\n\nBeyond your sources: [[7]] is not a real citation.', citations: [] },
      ],
      sent,
    );
    expect(content).toBe(
      'Osmosis moves water across a membrane[[1]], toward more solute.[[2]][[3]]\n\nIn short, water follows salt.[[3]] Cells never shrink.[[?]]\n\nBeyond your sources: [ [7] ] is not a real citation.',
    );
    expect(citations.map((c) => [c.ordinal, c.chunkId])).toEqual([
      [1, 'c1'],
      [2, 'c1'],
      [3, 'c2'],
    ]);
    expect(dropped).toBe(1);
    expect(stripMarkers(content)).not.toMatch(/\[\[/);
  });
});

describe('helpers', () => {
  it('titles passages by page or section', () => {
    expect(passageTitle({ sourceTitle: 'Bio', pageStart: 3, pageEnd: 4, headingPath: ['A'] })).toBe('Bio, pages 3–4');
    expect(passageTitle({ sourceTitle: 'Bio', pageStart: 3, pageEnd: 3, headingPath: [] })).toBe('Bio, page 3');
    expect(passageTitle({ sourceTitle: 'Notes', pageStart: null, pageEnd: null, headingPath: ['Cells', 'Osmosis'] })).toBe('Notes, Cells › Osmosis');
    expect(passageTitle({ sourceTitle: 'Notes', pageStart: null, pageEnd: null, headingPath: [] })).toBe('Notes');
  });

  it('borrows the previous question for short follow-ups', () => {
    expect(retrievalQuery('why?', 'How does osmosis work in plant cells')).toBe('How does osmosis work in plant cells why?');
    expect(retrievalQuery('What does the second source say about ATP use?', 'How does osmosis work')).toBe('What does the second source say about ATP use?');
    expect(retrievalQuery('why?', null)).toBe('why?');
  });

  it('defuses marker-like text', () => {
    expect(defuseMarkers('see [[1]] and [[?]]')).toBe('see [ [1] ] and [ [?] ]');
  });
});

describe('modes', () => {
  it('match the research prompt’s modes', async () => {
    const { RESEARCH_MODES } = await import('@lumen/ai');
    const { RESEARCH_MODE_VALUES } = await import('../src/domain/research-answers');
    expect([...RESEARCH_MODE_VALUES]).toEqual([...RESEARCH_MODES]);
  });
});
