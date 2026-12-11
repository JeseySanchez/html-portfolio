import { describe, expect, it } from 'vitest';
import { groundItem, locateQuote, normalizeSourceCards, normalizeSourceQuiz, PRACTICE, type PracticePassage, type SourceQuizDraft } from '../src/domain';

const TEXT = 'Osmosis moves  water across a\nmembrane. The cell “swells” in pure water — and shrinks in salty water.';
const passages: PracticePassage[] = [
  { n: 1, chunkId: 'c1', sourceId: 's1', sourceTitle: 'Notes', pageStart: 3, pageEnd: 3, charStart: 1000, text: TEXT },
  { n: 2, chunkId: 'c2', sourceId: 's2', sourceTitle: 'Book', pageStart: null, pageEnd: null, charStart: 0, text: 'The printing press spread books across Europe quickly.' },
];

describe('locateQuote', () => {
  it('finds a quote ignoring case, spacing and curly punctuation, with offsets in the original text', () => {
    const found = locateQuote(TEXT, 'osmosis moves water across a membrane.');
    expect(found).not.toBeNull();
    expect(TEXT.slice(found!.start, found!.end)).toBe('Osmosis moves  water across a\nmembrane.');

    const curly = locateQuote(TEXT, 'The cell "swells" in pure water - and shrinks');
    expect(TEXT.slice(curly!.start, curly!.end)).toBe('The cell “swells” in pure water — and shrinks');
  });

  it('strips wrapping quotation marks but rejects paraphrase, ellipses and fragments too short to mean anything', () => {
    expect(locateQuote(TEXT, '“Osmosis moves water across a membrane.”')).not.toBeNull();
    expect(locateQuote(TEXT, 'Osmosis carries water across a membrane.')).toBeNull();
    expect(locateQuote(TEXT, 'Osmosis moves water ... membrane.')).toBeNull();
    expect(locateQuote(TEXT, 'Osmosis…')).toBeNull();
    expect(locateQuote(TEXT, 'water')).toBeNull();
    expect(locateQuote(TEXT, 'x'.repeat(PRACTICE.quoteMaxChars + 1))).toBeNull();
  });
});

describe('groundItem', () => {
  it('turns a passage number and quote into offsets in the whole source, using the source’s own text', () => {
    const g = groundItem({ passage: 1, quote: 'the cell "swells" in pure water' }, passages);
    expect(typeof g).toBe('object');
    if (typeof g === 'string') return;
    expect(g).toMatchObject({ sourceId: 's1', chunkId: 'c1', sourceTitle: 'Notes', pageStart: 3, quote: 'The cell “swells” in pure water' });
    expect(g.charStart).toBe(1000 + TEXT.indexOf('The cell'));
    expect(g.charEnd - g.charStart).toBe(g.quote.length);
  });

  it('refuses a passage that does not exist or a quote from another passage', () => {
    expect(groundItem({ passage: 3, quote: 'The printing press spread books' }, passages)).toMatch(/doesn't exist/);
    expect(groundItem({ passage: 1.5, quote: 'The printing press spread books' }, passages)).toMatch(/doesn't exist/);
    expect(groundItem({ passage: 1, quote: 'The printing press spread books' }, passages)).toMatch(/not in passage 1/);
  });
});

describe('normalizeSourceCards', () => {
  const good = (front: string, quote = 'Osmosis moves water across a membrane') => ({ type: 'basic' as const, front, back: 'An answer.', passage: 1, quote });

  it('keeps grounded cards and drops malformed, repeated and ungrounded ones', () => {
    const r = normalizeSourceCards(
      {
        cards: [
          good('What moves water across a membrane?'),
          good('what moves water  across a membrane?'),
          good('Who spread books?', 'The printing press spread books across Europe'),
          { type: 'cloze', front: 'No hidden part here.', back: '', passage: 1, quote: 'Osmosis moves water across a membrane' },
          { type: 'cloze', front: '{{Osmosis}} moves water across a membrane.', back: '', passage: 1, quote: 'Osmosis moves water across a membrane' },
          good('Already have this one?'),
        ],
      },
      { passages, existingFronts: ['Already have this one?'], minCards: 2 },
    );
    expect(r.cards.map((c) => c.front)).toEqual(['What moves water across a membrane?', '{{Osmosis}} moves water across a membrane.']);
    expect(r.problems).toHaveLength(4);
    expect(r.problems.join(' ')).toMatch(/Card 2 repeats/);
    expect(r.problems.join(' ')).toMatch(/Card 3: its quote is not in passage 1/);
    expect(r.ok).toBe(true);
    expect(r.cards[0]!.passage.charStart).toBe(1000);
  });

  it('rejects a set with too few good cards', () => {
    expect(normalizeSourceCards({ cards: [good('One?')] }, { passages, existingFronts: [] }).ok).toBe(false);
  });
});

describe('normalizeSourceQuiz', () => {
  const q = (stem: string, passage: number, quote: string): SourceQuizDraft['questions'][number] => ({
    type: 'mcq',
    stem,
    options: ['True', 'False', 'Only in plants', 'Only in salt water'],
    correct_option: 0,
    correct_boolean: true,
    accepted_answers: [],
    model_answer: '',
    criteria: [],
    explanation: 'Because the source says so in as many words.',
    difficulty: 1,
    passage,
    quote,
  });
  const shortAnswer: SourceQuizDraft['questions'][number] = {
    ...q('Explain why a cell in salty water shrinks.', 1, 'shrinks in salty water'),
    type: 'short_answer',
    options: [],
    model_answer: 'Water leaves the cell by osmosis toward the saltier side.',
    criteria: ['Names osmosis', 'Says water moves toward more solute'],
  };

  it('matches each validated question with its own passage, even after an invalid one', () => {
    const r = normalizeSourceQuiz(
      {
        title: 'Membranes',
        questions: [
          { ...q('', 1, 'Osmosis moves water across a membrane'), stem: 'x' },
          q('Osmosis moves water across a membrane.', 1, 'Osmosis moves water across a membrane'),
          q('The printing press spread books slowly.', 2, 'The printing press spread books across Europe quickly'),
          shortAnswer,
        ],
      },
      { passages, expectedCount: 4 },
    );
    expect(r.questions.map((x) => x.index)).toEqual([1, 2, 3]);
    expect(r.questions.map((x) => x.passage.sourceId)).toEqual(['s1', 's2', 's1']);
    expect(r.questions[1]!.passage.quote).toBe('The printing press spread books across Europe quickly');
    expect(r.questions.every((x) => x.conceptKeys.length === 0)).toBe(true);
    expect(r.problems.join(' ')).toMatch(/Question 1/);
  });

  it('reports quotes that are not in the passage, and questions repeated from earlier quizzes', () => {
    const r = normalizeSourceQuiz(
      { title: 'Membranes', questions: [q('Osmosis moves water across a membrane.', 2, 'Osmosis moves water across a membrane'), q('Pure water makes a cell swell.', 1, 'swells” in pure water'), shortAnswer] },
      { passages, expectedCount: 3, avoidStems: ['pure water makes a cell  swell.'] },
    );
    expect(r.questions).toHaveLength(1);
    expect(r.problems).toEqual(['Question 1: its quote is not in passage 2 word for word.', 'Question 2 repeats a question from an earlier quiz.']);
  });
});
