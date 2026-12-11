import { describe, expect, it } from 'vitest';
import { deadlinePressure, detectGaps, prerequisitesOf, rankNextActions, type ConceptSignal, type NextActionInput } from '../src/domain';

const now = new Date('2026-12-11T10:00:00Z');
const concept = (id: string, over: Partial<ConceptSignal> = {}): ConceptSignal => ({
  id,
  name: id,
  taughtIn: { lessonId: `lesson-${id}`, lessonTitle: `Lesson ${id}`, order: 0 },
  state: 'unseen',
  mastery: null,
  evidenceCount: 0,
  recent: { correct: 0, total: 0 },
  retrievability: null,
  ...over,
});
const base = (over: Partial<NextActionInput> = {}): NextActionInput => ({
  now,
  path: { id: 'p', goalAligned: true, targetDate: null, remainingMinutes: 120 },
  sessionMinutes: 25,
  upcoming: { lessonId: 'next', title: 'While loops', moduleTitle: 'Loops', minutes: 15, inProgress: false, startsModule: false },
  cards: { due: 0 },
  finishedModules: [],
  recent: { reviews: 0, lessonsCompleted: 0 },
  gaps: [],
  concepts: [],
  ...over,
});

describe('gap detection', () => {
  it('walks prerequisite edges back at most three steps', () => {
    const edges = [
      { from: 'b', to: 'a' },
      { from: 'c', to: 'b' },
      { from: 'd', to: 'c' },
      { from: 'e', to: 'd' },
    ];
    expect([...prerequisitesOf(['a'], edges)].sort()).toEqual(['b', 'c', 'd']);
  });

  it('flags weak or skipped prerequisites of the upcoming lesson, and weak practised concepts', () => {
    const concepts = [
      concept('for', { state: 'practicing', mastery: 0.4, evidenceCount: 4, recent: { correct: 1, total: 4 } }),
      concept('vars', { state: 'unseen' }),
      concept('print', { state: 'introduced' }),
      concept('lists', { state: 'practicing', mastery: 0.65, evidenceCount: 5, recent: { correct: 2, total: 5 } }),
      concept('sets', { state: 'proficient', mastery: 0.8, evidenceCount: 6, recent: { correct: 5, total: 5 } }),
      concept('old', { state: 'mastered', mastery: 0.9, evidenceCount: 8, recent: { correct: 5, total: 5 }, retrievability: 0.6 }),
      concept('entry', { state: 'unseen', taughtIn: null }),
    ];
    const edges = [
      { from: 'for', to: 'while' },
      { from: 'vars', to: 'while' },
      { from: 'print', to: 'while' },
      { from: 'entry', to: 'while' },
      { from: 'lists', to: 'sets' },
    ];
    const gaps = detectGaps({ concepts, edges, upcoming: { lessonId: 'next', title: 'While loops', conceptIds: ['while'] } });
    expect(gaps.map((g) => [g.kind, g.conceptId])).toEqual([
      ['prerequisite', 'vars'],
      ['prerequisite', 'for'],
      ['direct', 'lists'],
      ['decay', 'old'],
    ]);
    expect(gaps.find((g) => g.conceptId === 'lists')?.hasDependents).toBe(true);
  });

  it('needs three items of evidence before a low average alone is a gap', () => {
    const thin = concept('x', { state: 'practicing', mastery: 0.4, evidenceCount: 2, recent: { correct: 1, total: 2 } });
    expect(detectGaps({ concepts: [thin], edges: [], upcoming: null })).toEqual([]);
  });
});

describe('next best action', () => {
  it('suggests the next lesson when nothing else is going on', () => {
    const [top, ...rest] = rankNextActions(base());
    expect(top).toMatchObject({ kind: 'continue_lesson', title: 'Start “While loops”' });
    expect(top!.reason).toContain('next lesson in Loops');
    expect(rest).toEqual([]);
  });

  it('puts a big review backlog first but leaves a small one as an alternative', () => {
    expect(rankNextActions(base({ cards: { due: 25 } }))[0]?.kind).toBe('review_cards');
    const small = rankNextActions(base({ cards: { due: 3 } }));
    expect(small.map((a) => a.kind)).toEqual(['continue_lesson', 'review_cards']);
    expect(small[1]!.title).toBe('Review 3 due cards');
  });

  it('sends the learner back to a weak prerequisite before the lesson that builds on it', () => {
    const c = concept('for loops', { state: 'practicing', mastery: 0.4, evidenceCount: 4, recent: { correct: 1, total: 4 } });
    const gaps = detectGaps({ concepts: [c], edges: [{ from: 'for loops', to: 'while' }], upcoming: { lessonId: 'next', title: 'While loops', conceptIds: ['while'] } });
    const [top, second] = rankNextActions(base({ gaps, concepts: [c] }));
    expect(top).toMatchObject({ kind: 'revisit_prerequisite', title: 'Revisit for loops', target: { lessonId: 'lesson-for loops' } });
    expect(top!.reason).toBe('“While loops” builds on for loops, and you got 1 of your last 4 answers on it right.');
    expect(second?.kind).toBe('continue_lesson');
  });

  it('offers the module test after the last lesson of a module, until it is passed', () => {
    const finished = (bestScore: number | null) => [{ id: 'm1', title: 'Basics', justFinished: true, test: { attempts: bestScore === null ? 0 : 1, bestScore, available: true } }];
    expect(rankNextActions(base({ finishedModules: finished(null) }))[0]?.kind).toBe('take_module_test');
    expect(rankNextActions(base({ finishedModules: finished(0.5) }))[0]?.reason).toContain('best score so far is 50%');
    expect(rankNextActions(base({ finishedModules: finished(0.8) })).map((a) => a.kind)).toEqual(['continue_lesson']);
  });

  it('is deterministic and logs every feature it scored', () => {
    const input = base({ cards: { due: 8 } });
    expect(rankNextActions(input)).toEqual(rankNextActions(input));
    expect(Object.keys(rankNextActions(input)[0]!.features).sort()).toEqual(
      ['blocking_factor', 'deadline_pressure', 'due_pressure', 'fatigue', 'gap_severity', 'goal_alignment', 'momentum', 'novelty_balance', 'time_fit'].sort(),
    );
  });

  it('measures deadline pressure from minutes left per day against the session length', () => {
    expect(deadlinePressure({ now, targetDate: null, remainingMinutes: 600, sessionMinutes: 25 })).toBe(0);
    expect(deadlinePressure({ now, targetDate: '2027-03-01', remainingMinutes: 300, sessionMinutes: 25 })).toBe(0);
    expect(deadlinePressure({ now, targetDate: '2026-12-13', remainingMinutes: 300, sessionMinutes: 25 })).toBe(1);
    expect(deadlinePressure({ now, targetDate: '2026-12-01', remainingMinutes: 10, sessionMinutes: 25 })).toBe(1);
    const tight = rankNextActions(base({ path: { id: 'p', goalAligned: true, targetDate: '2026-12-13', remainingMinutes: 300 } }));
    expect(tight[0]!.reason).toContain('you need about 100 minutes a day');
  });
});
