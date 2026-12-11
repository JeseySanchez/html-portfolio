import { z } from 'zod';

export const QUESTION_TYPES = ['mcq', 'true_false', 'fill_blank', 'short_answer'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type AssessmentKind = 'lesson_quiz' | 'module_test' | 'source_quiz';

export const QUESTION_COUNT: Record<AssessmentKind, number> = { lesson_quiz: 5, module_test: 10, source_quiz: 10 };
/** Question sets kept per lesson or module; "New questions" is refused after this. */
export const MAX_ASSESSMENT_SETS = 5;
/** Score at or above which an attempt counts as passed (shown to the learner; not mastery). */
export const PASS_SCORE = 0.7;
/** A short answer meeting at least this share of its criteria is marked correct. */
export const SHORT_ANSWER_CORRECT = 0.6;
export const SHORT_ANSWER_MAX = 1500;

// ---------------------------------------------------------------------------
// Generated questions (mirrors packages/ai AssessmentSchema)
// ---------------------------------------------------------------------------

export interface AssessmentDraft {
  title: string;
  questions: {
    type: QuestionType;
    stem: string;
    options: string[];
    correct_option: number;
    correct_boolean: boolean;
    accepted_answers: string[];
    model_answer: string;
    criteria: string[];
    explanation: string;
    concept_keys: string[];
    difficulty: number;
  }[];
}

export type QuestionPrompt = { stem: string; options?: string[] };
export type AnswerKey =
  | { type: 'mcq'; correct: number }
  | { type: 'true_false'; correct: boolean }
  | { type: 'fill_blank'; accepted: string[] }
  | { type: 'short_answer'; modelAnswer: string; criteria: string[] };

export interface NormalizedQuestion {
  type: QuestionType;
  prompt: QuestionPrompt;
  answerKey: AnswerKey;
  explanation: string;
  difficulty: number;
  conceptKeys: string[];
  /** Position of the question in the generated draft (0-based), to match it with its source passage. */
  index: number;
}

const BLANK = /_{3,}/g;
const clean = (s: string) => s.replace(/\s+$/g, '').trim();

/**
 * Validates generated questions. Returns the cleaned questions and the problems to send back in the
 * repair round; the caller saves nothing while problems remain. `shuffle` reorders mcq options so the
 * correct answer's position carries no signal (defaults to a random shuffle).
 */
export function normalizeAssessment(
  draft: AssessmentDraft,
  opts: { expectedCount: number; conceptKeys: string[]; shuffle?: <T>(items: T[]) => T[] },
): { title: string; questions: NormalizedQuestion[]; problems: string[] } {
  const problems: string[] = [];
  const known = new Set(opts.conceptKeys);
  const shuffle = opts.shuffle ?? shuffleRandom;
  if (draft.questions.length !== opts.expectedCount) problems.push(`Write exactly ${opts.expectedCount} questions (got ${draft.questions.length}).`);
  if (!draft.questions.some((q) => q.type === 'short_answer')) problems.push('Include at least one short answer question.');
  if (draft.questions.filter((q) => q.type === 'true_false').length > Math.max(1, Math.floor(opts.expectedCount / 4))) problems.push('Use fewer true/false questions.');

  const stems = new Set<string>();
  const questions: NormalizedQuestion[] = [];
  draft.questions.forEach((q, i) => {
    const n = i + 1;
    const stem = clean(q.stem);
    const explanation = clean(q.explanation);
    if (stem.length < 8 || stem.length > 1500) problems.push(`Question ${n}: the question text is missing or too long.`);
    if (stems.has(stem.toLowerCase())) problems.push(`Question ${n} repeats an earlier question.`);
    stems.add(stem.toLowerCase());
    if (explanation.length < 10 || explanation.length > 2000) problems.push(`Question ${n}: write a 1-4 sentence explanation.`);
    const unknown = q.concept_keys.filter((k) => !known.has(k));
    if (unknown.length > 0) problems.push(`Question ${n} uses concept keys not in the list: ${unknown.join(', ')}.`);
    if (known.size > 0 && q.concept_keys.length === 0) problems.push(`Question ${n}: tag it with at least one concept key.`);
    const conceptKeys = [...new Set(q.concept_keys.filter((k) => known.has(k)))].slice(0, 3);
    const difficulty = Math.min(3, Math.max(1, Math.round(q.difficulty || 2)));
    const base = { type: q.type, explanation, difficulty, conceptKeys, index: i };

    switch (q.type) {
      case 'mcq': {
        const options = q.options.map(clean);
        const distinct = new Set(options.map((o) => o.toLowerCase()));
        if (options.length !== 4 || distinct.size !== 4 || options.some((o) => o.length === 0 || o.length > 400)) {
          problems.push(`Question ${n}: multiple choice needs exactly 4 distinct, non-empty options.`);
          return;
        }
        if (!Number.isInteger(q.correct_option) || q.correct_option < 0 || q.correct_option > 3) {
          problems.push(`Question ${n}: correct_option must be 0, 1, 2 or 3.`);
          return;
        }
        if (options.some((o) => /\b(all|none) of the above\b/i.test(o))) problems.push(`Question ${n}: don't use "all/none of the above".`);
        const order = shuffle([0, 1, 2, 3]);
        questions.push({ ...base, prompt: { stem, options: order.map((k) => options[k]!) }, answerKey: { type: 'mcq', correct: order.indexOf(q.correct_option) } });
        return;
      }
      case 'true_false':
        questions.push({ ...base, prompt: { stem }, answerKey: { type: 'true_false', correct: q.correct_boolean } });
        return;
      case 'fill_blank': {
        const blanks = stem.match(BLANK)?.length ?? 0;
        const accepted = [...new Set(q.accepted_answers.map(clean).filter((a) => a.length > 0 && a.length <= 60))].slice(0, 8);
        if (blanks !== 1) problems.push(`Question ${n}: a fill-in-the-blank needs exactly one blank written as ___.`);
        if (accepted.length === 0) problems.push(`Question ${n}: list the accepted answers for the blank (short words or numbers).`);
        if (blanks === 1 && accepted.length > 0) questions.push({ ...base, prompt: { stem: stem.replace(BLANK, '___') }, answerKey: { type: 'fill_blank', accepted } });
        return;
      }
      case 'short_answer': {
        const criteria = q.criteria.map(clean).filter((c) => c.length > 0);
        const modelAnswer = clean(q.model_answer);
        if (criteria.length < 1 || criteria.length > 5) problems.push(`Question ${n}: a short answer needs 2-4 grading criteria.`);
        if (modelAnswer.length < 10) problems.push(`Question ${n}: include a model answer.`);
        if (criteria.length >= 1 && criteria.length <= 5 && modelAnswer.length >= 10) {
          questions.push({ ...base, prompt: { stem }, answerKey: { type: 'short_answer', modelAnswer, criteria } });
        }
        return;
      }
    }
  });
  const title = clean(draft.title).slice(0, 200) || 'Check your understanding';
  return { title, questions, problems };
}

export function shuffleRandom<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// ---------------------------------------------------------------------------
// Answers and deterministic grading
// ---------------------------------------------------------------------------

export const answerSchemas = {
  mcq: z.object({ choice: z.coerce.number().int().min(0).max(3) }),
  true_false: z.object({ value: z.enum(['true', 'false']).transform((v) => v === 'true') }),
  fill_blank: z.object({ value: z.string().trim().min(1, 'Type your answer.').max(120, 'Keep the answer under 120 characters.') }),
  short_answer: z.object({
    text: z.string().trim().min(3, 'Write your answer.').max(SHORT_ANSWER_MAX, `Keep your answer under ${SHORT_ANSWER_MAX} characters.`),
  }),
} as const;

/** Lower case, accents removed, punctuation and articles at the edges dropped, spaces collapsed. */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[“”"'`’]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '')
    .replace(/[.,;:!?]+$/, '')
    .trim();
}

function asNumber(s: string): number | null {
  const t = s.replace(/,(?=\d{3}\b)/g, '').replace(/\s/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(t)) return null;
  const n = Number(t.replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

export function matchesBlank(value: string, accepted: string[]): boolean {
  const v = normalizeAnswer(value);
  const vn = asNumber(v);
  return accepted.some((a) => {
    const target = normalizeAnswer(a);
    if (target === v) return true;
    const tn = asNumber(target);
    return vn !== null && tn !== null && Math.abs(vn - tn) <= 1e-9 * Math.max(1, Math.abs(tn));
  });
}

export type ObjectiveAnswer = { choice: number } | { value: boolean } | { value: string };

/** Grades mcq, true/false and fill-in answers. Short answers are graded by the AI rubric grader. */
export function gradeObjective(key: AnswerKey, answer: ObjectiveAnswer): boolean {
  switch (key.type) {
    case 'mcq':
      return 'choice' in answer && answer.choice === key.correct;
    case 'true_false':
      return 'value' in answer && answer.value === key.correct;
    case 'fill_blank':
      return 'value' in answer && typeof answer.value === 'string' && matchesBlank(answer.value, key.accepted);
    case 'short_answer':
      throw new Error('short answers are graded by the rubric grader');
  }
}

/** Score for a rubric: share of criteria met, rounded to 3 places. */
export function rubricScore(met: boolean[]): number {
  if (met.length === 0) return 0;
  return Math.round((met.filter(Boolean).length / met.length) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface ResultInput {
  questions: { id: string; concepts: { id: string; name: string }[] }[];
  responses: { question_id: string; score: number; is_correct: boolean }[];
}

/** Score, correct count and a per-concept breakdown (weakest first). */
export function summarizeAttempt({ questions, responses }: ResultInput) {
  const byQuestion = new Map(responses.map((r) => [r.question_id, r]));
  const total = questions.length;
  const score = total === 0 ? 0 : Math.round((questions.reduce((s, q) => s + Number(byQuestion.get(q.id)?.score ?? 0), 0) / total) * 1000) / 1000;
  const correctCount = questions.filter((q) => byQuestion.get(q.id)?.is_correct).length;
  const concepts = new Map<string, { id: string; name: string; earned: number; possible: number }>();
  for (const q of questions) {
    for (const c of q.concepts) {
      const entry = concepts.get(c.id) ?? { id: c.id, name: c.name, earned: 0, possible: 0 };
      entry.possible += 1;
      entry.earned += Number(byQuestion.get(q.id)?.score ?? 0);
      concepts.set(c.id, entry);
    }
  }
  const byConcept = [...concepts.values()].map((c) => ({ ...c, share: c.possible === 0 ? 0 : c.earned / c.possible })).sort((a, b) => a.share - b.share || a.name.localeCompare(b.name));
  return { score, correctCount, total, passed: score >= PASS_SCORE, byConcept };
}

/** What a quiz or test is about: one lesson, or a whole module. */
export type AssessmentScope = { kind: 'lesson_quiz'; lessonId: string } | { kind: 'module_test'; moduleId: string };
