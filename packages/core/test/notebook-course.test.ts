import { describe, expect, it } from 'vitest';
import { COURSE, courseRequestSchema, normalizeNotebookCourse, withoutCitationMarkers, type CourseDraft } from '../src/domain';

const objective = (statement: string, concepts: string[]) => ({ statement, bloom_level: 'understand' as const, concepts });

function draft(passages: { first: number[]; exercise: number[]; last: number[] }): CourseDraft {
  return {
    title: 'Cells and water',
    description: 'From your notes.',
    level_from: 1,
    level_to: 3,
    concepts: [
      { key: 'osmosis', name: 'Osmosis', summary: 'Water moves toward solute.', difficulty: 2 },
      { key: 'tonicity', name: 'Tonicity', summary: 'How solutions compare.', difficulty: 2 },
    ],
    assumed_prior_knowledge: [],
    prerequisites: [{ concept: 'tonicity', requires: 'osmosis' }],
    modules: [
      {
        title: 'Water',
        summary: 'Why cells swell.',
        milestone: false,
        lessons: [
          { title: 'Osmosis', kind: 'lesson', est_minutes: 15, objectives: [objective('Explain osmosis', ['osmosis'])], passages: passages.first },
          { title: 'Practise osmosis', kind: 'exercise', est_minutes: 10, objectives: [objective('Predict swelling', ['osmosis'])], passages: passages.exercise },
        ],
      },
      {
        title: 'Solutions',
        summary: 'Comparing solutions.',
        milestone: true,
        lessons: [{ title: 'Tonicity', kind: 'lesson', est_minutes: 15, objectives: [objective('Compare solutions', ['tonicity'])], passages: passages.last }],
      },
    ],
  };
}

describe('normalizeNotebookCourse', () => {
  it('keeps each lesson’s valid passages in order, without repeats, and lets an exercise practise the lessons before it', () => {
    const { passages, problems } = normalizeNotebookCourse(draft({ first: [2, 1, 2], exercise: [], last: [3, 4] }), 4, false);
    expect(problems).toEqual([]);
    expect(passages).toEqual([[[2, 1], [2, 1]], [[3, 4]]]);
  });

  it('reports passages that don’t exist and lessons with none, for the repair round', () => {
    const { passages, problems } = normalizeNotebookCourse(draft({ first: [1, 9, 0, 1.5], exercise: [], last: [] }), 4, true);
    expect(passages[0]![0]).toEqual([1]);
    expect(problems).toContain("Lesson \"Osmosis\" names passages that don't exist (9, 0, 1.5); passages are numbered 1 to 4.");
    expect(problems).toContain('Lesson "Tonicity" names no passages. Every lesson lists the passages it teaches from.');
  });

  it('caps a lesson’s passages', () => {
    const many = Array.from({ length: 20 }, (_, i) => i + 1);
    const { passages } = normalizeNotebookCourse(draft({ first: many, exercise: [], last: [20] }), 20, true);
    expect(passages[0]![0]).toHaveLength(COURSE.maxPassagesPerLesson);
  });

  it('sends back a course that leaves most of the sources unused, unless the learner asked for a focus', () => {
    const narrow = draft({ first: [1], exercise: [], last: [2] });
    expect(normalizeNotebookCourse(narrow, 20, false).problems).toContain('The lessons use only 2 of the 20 passages. Cover the main content of all the sources.');
    expect(normalizeNotebookCourse(narrow, 20, true).problems).toEqual([]);
    expect(normalizeNotebookCourse(narrow, 3, false).problems).toEqual([]);
  });
});

describe('courseRequestSchema', () => {
  const id = '9c7a3b5e-0d1f-4a2b-8c3d-1e2f3a4b5c6d';
  it('tidies the focus and requires a target above the current level', () => {
    expect(courseRequestSchema.parse({ sourceIds: [id], currentLevel: 1, targetLevel: 3, focus: '  chapters\n 1-3 ' })).toEqual({ sourceIds: [id], currentLevel: 1, targetLevel: 3, focus: 'chapters 1-3' });
    expect(courseRequestSchema.parse({ sourceIds: [id], currentLevel: 0, targetLevel: 2, focus: '   ' }).focus).toBeNull();
    expect(courseRequestSchema.safeParse({ sourceIds: [id], currentLevel: 3, targetLevel: 3 }).success).toBe(false);
    expect(courseRequestSchema.safeParse({ sourceIds: [], currentLevel: 0, targetLevel: 2 }).success).toBe(false);
    expect(courseRequestSchema.safeParse({ sourceIds: [id], currentLevel: 0, targetLevel: 2, focus: 'x'.repeat(COURSE.focusMaxChars + 1) }).success).toBe(false);
  });
});

describe('withoutCitationMarkers', () => {
  it('removes citation markers so lesson text can feed other prompts', () => {
    expect(withoutCitationMarkers('Cells swell [[1]] in water [[2]][[?]]. Done.')).toBe('Cells swell in water. Done.');
    expect(withoutCitationMarkers('A list [1] stays.')).toBe('A list [1] stays.');
  });
});
