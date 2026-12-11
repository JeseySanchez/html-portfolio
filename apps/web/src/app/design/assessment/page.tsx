import 'katex/dist/katex.min.css';
import type { AssessmentView } from '@lumen/core';
import { summarizeAttempt, type PassageView } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { AssessmentBody } from '@/components/assessments/assessment-body';

export const metadata = { title: 'Lesson quiz' };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const spread = { id: id(101), name: 'Spread' };
const centre = { id: id(102), name: 'Measures of centre' };

const questions: AssessmentView['questions'] = [
  { id: id(11), position: 1, type: 'mcq', stem: 'Which value is the **median** of $3, 9, 4, 1, 7$?', options: ['$4$', '$4.8$', '$7$', '$9$'], concepts: [centre] },
  { id: id(12), position: 2, type: 'true_false', stem: 'Adding one very large value to a data set moves the median more than the mean.', options: [], concepts: [centre] },
  { id: id(13), position: 3, type: 'fill_blank', stem: 'The difference between the largest and the smallest value is called the ____.', options: [], concepts: [spread] },
  { id: id(14), position: 4, type: 'short_answer', stem: 'House prices in a town include a few very expensive homes. Should a report use the mean or the median price? Explain.', options: [], concepts: [centre, spread] },
  { id: id(15), position: 5, type: 'mcq', stem: 'Which measure is **least** affected by outliers?', options: ['Range', 'Mean', 'Interquartile range', 'Maximum'], concepts: [spread] },
];

const answers: AssessmentView['answers'] = {
  [id(11)]: { answer: { choice: 0 }, isCorrect: true, score: 1, grader: 'auto', feedback: null, rubric: null, correct: { type: 'mcq', correctOption: 0 }, explanation: 'Sorted, the values are $1, 3, 4, 7, 9$. The middle one is $4$.', passage: null },
  [id(12)]: { answer: { value: true }, isCorrect: false, score: 0, grader: 'auto', feedback: null, rubric: null, correct: { type: 'true_false', correctBoolean: false }, explanation: 'The mean moves towards the large value; the median only moves by at most one position.', passage: null },
  [id(13)]: { answer: { value: 'range' }, isCorrect: true, score: 1, grader: 'auto', feedback: null, rubric: null, correct: { type: 'fill_blank', acceptedAnswers: ['range'] }, explanation: 'The range is the maximum minus the minimum.', passage: null },
  [id(14)]: {
    answer: { text: 'The median, because the expensive houses pull the mean up.' },
    isCorrect: true,
    score: 0.67,
    grader: 'ai',
    feedback: 'Right choice and the key reason. Say what the median represents for a typical buyer to make it complete.',
    rubric: [
      { criterion: 'Chooses the median', met: true, note: '' },
      { criterion: 'Explains that a few high prices pull the mean up', met: true, note: '' },
      { criterion: 'Says the median reflects a typical home', met: false, note: 'Not mentioned.' },
    ],
    correct: { type: 'short_answer', modelAnswer: 'The median. A few very expensive homes raise the mean above what most homes cost, while the median stays at the price of a typical home.' },
    explanation: 'Skewed data is better summarised by the median.',
    passage: null,
  },
  [id(15)]: { answer: { choice: 2 }, isCorrect: true, score: 1, grader: 'auto', feedback: null, rubric: null, correct: { type: 'mcq', correctOption: 2 }, explanation: 'The interquartile range ignores the lowest and highest quarter of the values.', passage: null },
};

const SOURCE = id(201);
const passage = (quote: string, page: number, at: number): PassageView => ({ sourceId: SOURCE, sourceTitle: 'Field guide to statistics.pdf', pageStart: page, pageEnd: page, at, len: quote.length, quote });
const sourcePassages: Record<string, PassageView | null> = {
  [id(11)]: passage('The median is the middle value once the data are sorted.', 4, 1200),
  [id(12)]: passage('A single extreme value drags the mean towards it, while the median barely moves.', 5, 2310),
  [id(13)]: { ...passage('The range is the largest value minus the smallest.', 7, 4020), sourceId: null },
  [id(14)]: passage('For skewed data such as incomes or house prices, report the median.', 6, 3105),
  [id(15)]: passage('The interquartile range ignores the top and bottom quarter of the data.', 8, 5150),
};

function fixture(state: string): AssessmentView {
  if (state === 'source') {
    const base = fixture('done');
    return {
      ...base,
      assessment: { ...base.assessment, kind: 'source_quiz', title: 'Check your understanding: Field guide to statistics', questionCount: 5 },
      path: null,
      module: null,
      lesson: null,
      notebook: { id: id(200), title: 'Statistics reading' },
      answers: Object.fromEntries(Object.entries(base.answers).map(([qid, a]) => [qid, { ...a, passage: sourcePassages[qid] ?? null }])),
      questions: base.questions.map((q) => ({ ...q, concepts: [] })),
      summary: base.summary ? { ...base.summary, byConcept: [] } : null,
    };
  }
  const done = state === 'done';
  const answered = done ? answers : Object.fromEntries(Object.entries(answers).slice(0, state === 'start' ? 0 : 2));
  const responses = Object.entries(answers).map(([qid, a]) => ({ question_id: qid, score: a.score, is_correct: a.isCorrect }));
  return {
    assessment: { id: id(1), kind: 'lesson_quiz', title: 'Mean, median and spread', questionCount: 5, createdAt: new Date('2026-12-01') },
    path: { id: id(2), title: 'Statistics for everyday decisions' },
    module: { id: id(3), title: 'Describing data' },
    lesson: { id: id(4), title: 'Mean and median' },
    notebook: null,
    questions,
    attempt: state === 'start' ? null : { id: id(5), status: done ? 'completed' : 'in_progress', score: done ? 0.734 : null, startedAt: new Date('2026-12-02') },
    answers: answered,
    summary: done ? summarizeAttempt({ questions, responses }) : null,
    history: done ? [{ id: id(5), score: 0.734, completedAt: new Date('2026-12-02') }, { id: id(6), score: 0.4, completedAt: new Date('2026-11-28') }] : [],
    canCreateMore: true,
    aiGrading: true,
  };
}

/**
 * A lesson quiz at three stages (?state=start|progress|done), and a finished quiz from a notebook's
 * sources with the passage under each answer (?state=source), for visual, accessibility and
 * interaction review. Not served in production; its buttons call the real server actions, which
 * refuse a signed-out visitor.
 */
export default async function AssessmentDesignPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const state = (await searchParams).state ?? 'progress';
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <AssessmentBody view={fixture(state)} canGenerate />
    </main>
  );
}
