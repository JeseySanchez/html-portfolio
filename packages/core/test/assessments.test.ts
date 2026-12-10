import { describe, expect, it } from 'vitest';
import { gradeObjective, matchesBlank, normalizeAnswer, normalizeAssessment, rubricScore, summarizeAttempt, type AssessmentDraft } from '../src/domain';

const q = (over: Partial<AssessmentDraft['questions'][number]>): AssessmentDraft['questions'][number] => ({
  type: 'mcq',
  stem: 'What is the mean of 2 and 4?',
  options: ['1', '2', '3', '4'],
  correct_option: 2,
  correct_boolean: false,
  accepted_answers: [],
  model_answer: '',
  criteria: [],
  explanation: 'Add them and divide by two.',
  concept_keys: ['mean'],
  difficulty: 2,
  ...over,
});
const shortAnswer = q({ type: 'short_answer', stem: 'Why can one outlier move the mean?', options: [], model_answer: 'Every value enters the sum.', criteria: ['Every value is in the sum', 'A large value pulls it up'] });
const reverse = <T,>(items: T[]) => [...items].reverse();

describe('normalizeAssessment', () => {
  it('accepts a valid set and shuffles options while keeping the right answer', () => {
    const draft: AssessmentDraft = { title: ' Check ', questions: [q({}), q({ type: 'fill_blank', stem: 'The ___ is the middle value.', options: [], accepted_answers: ['median', ' Median '] }), shortAnswer] };
    const out = normalizeAssessment(draft, { expectedCount: 3, conceptKeys: ['mean'], shuffle: reverse });
    expect(out.problems).toEqual([]);
    expect(out.title).toBe('Check');
    expect(out.questions[0]!.prompt.options).toEqual(['4', '3', '2', '1']);
    expect(out.questions[0]!.answerKey).toEqual({ type: 'mcq', correct: 1 });
    expect(out.questions[1]!.answerKey).toEqual({ type: 'fill_blank', accepted: ['median', 'Median'] });
  });

  it('reports every problem for the repair round', () => {
    const draft: AssessmentDraft = {
      title: 'x',
      questions: [
        q({ options: ['a', 'a', 'b', 'c'] }),
        q({ correct_option: 7, stem: 'Another question here?' }),
        q({ type: 'fill_blank', stem: 'No blank in this sentence.', options: [], accepted_answers: [] }),
        q({ concept_keys: ['invented'], stem: 'Third distinct question?' }),
      ],
    };
    const { problems } = normalizeAssessment(draft, { expectedCount: 5, conceptKeys: ['mean'] });
    expect(problems.join('\n')).toMatch(/exactly 5 questions/);
    expect(problems.join('\n')).toMatch(/at least one short answer/);
    expect(problems.join('\n')).toMatch(/Question 1: multiple choice needs exactly 4 distinct/);
    expect(problems.join('\n')).toMatch(/Question 2: correct_option/);
    expect(problems.join('\n')).toMatch(/Question 3: a fill-in-the-blank needs exactly one blank/);
    expect(problems.join('\n')).toMatch(/Question 4 uses concept keys not in the list: invented/);
  });
});

describe('grading', () => {
  it('normalises typed answers', () => {
    expect(normalizeAnswer('  The  Médian. ')).toBe('median');
    expect(matchesBlank('the median', ['Median'])).toBe(true);
    expect(matchesBlank('3.0', ['3'])).toBe(true);
    expect(matchesBlank('1,000', ['1000'])).toBe(true);
    expect(matchesBlank('mean', ['median'])).toBe(false);
    expect(matchesBlank('', ['median'])).toBe(false);
  });

  it('grades objective questions', () => {
    expect(gradeObjective({ type: 'mcq', correct: 1 }, { choice: 1 })).toBe(true);
    expect(gradeObjective({ type: 'mcq', correct: 1 }, { choice: 2 })).toBe(false);
    expect(gradeObjective({ type: 'true_false', correct: false }, { value: false })).toBe(true);
    expect(gradeObjective({ type: 'fill_blank', accepted: ['5'] }, { value: '5.0' })).toBe(true);
    expect(() => gradeObjective({ type: 'short_answer', modelAnswer: 'x', criteria: [] }, { value: 'x' })).toThrow();
    expect(rubricScore([true, false, true])).toBe(0.667);
    expect(rubricScore([])).toBe(0);
  });

  it('summarises an attempt by concept, weakest first', () => {
    const s = summarizeAttempt({
      questions: [
        { id: 'a', concepts: [{ id: 'c1', name: 'Mean' }] },
        { id: 'b', concepts: [{ id: 'c2', name: 'Median' }] },
        { id: 'c', concepts: [{ id: 'c1', name: 'Mean' }] },
      ],
      responses: [
        { question_id: 'a', score: 1, is_correct: true },
        { question_id: 'b', score: 0.5, is_correct: false },
        { question_id: 'c', score: 1, is_correct: true },
      ],
    });
    expect(s).toMatchObject({ score: 0.833, correctCount: 2, total: 3, passed: true });
    expect(s.byConcept.map((c) => [c.name, c.share])).toEqual([
      ['Median', 0.5],
      ['Mean', 1],
    ]);
  });
});
