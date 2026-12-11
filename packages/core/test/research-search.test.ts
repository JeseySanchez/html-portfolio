import { describe, expect, it } from 'vitest';
import { buildSnippet, embeddingInput, fuseRankings, packBatches, queryTerms, stem } from '../src/domain/research';

describe('fuseRankings', () => {
  it('puts passages found by both words and meaning first', () => {
    const fused = fuseRankings({
      words: [
        { id: 'a', rank: 1 },
        { id: 'b', rank: 2 },
      ],
      meaning: [
        { id: 'c', rank: 1 },
        { id: 'b', rank: 2 },
      ],
    });
    expect(fused.map((f) => f.id)).toEqual(['b', 'a', 'c']);
    expect(fused[0]).toMatchObject({ matchedBy: ['words', 'meaning'] });
    expect(fused[0]!.score).toBeCloseTo(2 / 62);
  });

  it('is stable for ties and handles a missing list', () => {
    const fused = fuseRankings({ words: [{ id: 'z', rank: 1 }], meaning: [{ id: 'y', rank: 1 }] });
    expect(fused.map((f) => f.id)).toEqual(['y', 'z']);
    expect(fuseRankings({ words: [{ id: 'x', rank: 3 }] })).toEqual([{ id: 'x', score: 1 / 63, matchedBy: ['words'] }]);
    expect(fuseRankings({})).toEqual([]);
  });
});

describe('queryTerms and stem', () => {
  it('drops common words and repeats, keeps numbers and accents', () => {
    expect(queryTerms('How does WATER cross the cell membrane? Water!')).toEqual(['water', 'cross', 'cell', 'membrane']);
    expect(queryTerms('the 1918 pandemic’s café')).toEqual(['1918', 'pandemic', 'café']);
    expect(queryTerms('the a of')).toEqual([]);
  });

  it('reduces common English endings without mangling short words', () => {
    expect(stem('membranes')).toBe('membran');
    expect(stem('crossing')).toBe('cross');
    expect(stem('cross')).toBe('cross');
    expect(stem('osmosis')).toBe('osmosis');
    expect(stem('cells')).toBe('cell');
    expect(stem('gas')).toBe('gas');
    expect(stem('studies')).toBe('stud');
  });
});

describe('buildSnippet', () => {
  const filler = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. ';
  const passage = `${filler.repeat(8)}Osmosis moves water across a membrane toward more solute. ${filler.repeat(8)}`;

  it('centres on the search words and marks them', () => {
    const s = buildSnippet(passage, ['water', 'membranes']);
    expect(s.text).toContain('Osmosis moves water across a membrane');
    expect(s.leadingEllipsis).toBe(true);
    expect(s.trailingEllipsis).toBe(true);
    expect(s.text.length).toBeLessThanOrEqual(280);
    expect(s.highlights.map((h) => s.text.slice(h.start, h.end))).toEqual(['water', 'membrane']);
    // The offset maps the snippet back into the passage.
    expect(passage.slice(s.start, s.start + s.text.length)).toBe(s.text);
  });

  it('shows the opening when only the meaning matched', () => {
    const s = buildSnippet(passage, ['photosynthesis']);
    expect(s.start).toBe(0);
    expect(s.leadingEllipsis).toBe(false);
    expect(s.highlights).toEqual([]);
  });

  it('matches other forms of a word', () => {
    const s = buildSnippet('Membranes keep cells apart; crossing them takes energy.', ['membrane', 'crosses']);
    expect(s.highlights.map((h) => s.text.slice(h.start, h.end))).toEqual(['Membranes', 'crossing']);
  });

  it('keeps a short passage whole', () => {
    const s = buildSnippet('Cells divide by mitosis.', ['mitosis']);
    expect(s).toMatchObject({ text: 'Cells divide by mitosis.', start: 0, leadingEllipsis: false, trailingEllipsis: false });
    expect(s.highlights).toEqual([{ start: 16, end: 23 }]);
  });
});

describe('embedding batches', () => {
  it('adds the heading path for context', () => {
    expect(embeddingInput({ text: 'Body.', heading_path: ['Cells', 'Membranes'] })).toBe('Cells › Membranes\n\nBody.');
    expect(embeddingInput({ text: 'Body.', heading_path: [] })).toBe('Body.');
  });

  it('packs by count and by tokens, never leaving an item out', () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    expect(packBatches(items, () => 1, 4, 100).map((b) => b.length)).toEqual([4, 4, 2]);
    expect(packBatches(items, () => 30, 64, 100).map((b) => b.length)).toEqual([3, 3, 3, 1]);
    // One item over the token cap still goes, alone.
    expect(packBatches([1, 2], (n) => (n === 1 ? 500 : 1), 64, 100)).toEqual([[1], [2]]);
    expect(packBatches([], () => 1)).toEqual([]);
  });
});
