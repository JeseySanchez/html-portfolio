import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findCycle, formatMinutes, mergeAcyclic, normalizeCurriculum, pathRequestSchema, slugify, type CurriculumDraft, type Edge } from '../src/domain';

describe('findCycle', () => {
  it('returns null for a DAG and the cycle otherwise', () => {
    expect(findCycle([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'c' }])).toBeNull();
    const cycle = findCycle([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }]);
    expect(cycle).not.toBeNull();
    expect(cycle![0]).toBe(cycle![cycle!.length - 1]);
    expect(cycle!.length).toBe(4);
  });

  it('detects self loops and handles long chains without recursion limits', () => {
    expect(findCycle([{ from: 'x', to: 'x' }])).toEqual(['x', 'x']);
    const chain = Array.from({ length: 20_000 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));
    expect(findCycle(chain)).toBeNull();
  });
});

describe('mergeAcyclic', () => {
  it('keeps existing edges and rejects proposed edges that would close a cycle', () => {
    const existing = [{ from: 'vars', to: 'loops' }];
    const { accepted, rejected } = mergeAcyclic(existing, [
      { from: 'loops', to: 'vars' },
      { from: 'loops', to: 'functions' },
      { from: 'vars', to: 'loops' },
    ]);
    expect(accepted).toEqual([{ from: 'loops', to: 'functions' }]);
    expect(rejected).toEqual([{ from: 'loops', to: 'vars' }]);
  });

  const edgeArb = fc.record({ from: fc.integer({ min: 0, max: 7 }).map(String), to: fc.integer({ min: 0, max: 7 }).map(String) });
  it('property: merging any proposals into a DAG always yields a DAG that keeps every existing edge', () => {
    fc.assert(
      fc.property(fc.array(edgeArb, { maxLength: 30 }), fc.array(edgeArb, { maxLength: 30 }), (seed, proposed) => {
        // Build a valid starting DAG from the seed (forward edges only).
        const existing: Edge[] = seed.filter((e) => Number(e.from) < Number(e.to));
        const { accepted } = mergeAcyclic(existing, proposed);
        expect(findCycle([...existing, ...accepted])).toBeNull();
        for (const e of proposed) {
          const kept = accepted.some((a) => a.from === e.from && a.to === e.to) || existing.some((x) => x.from === e.from && x.to === e.to);
          // Anything not kept must have been unsafe or a self loop.
          if (!kept) expect(e.from === e.to || findCycle([...existing, ...accepted, e]) !== null).toBe(true);
        }
      }),
    );
  });
});

describe('slugify', () => {
  it('produces database-valid slugs', () => {
    expect(slugify('For Loops')).toBe('for-loops');
    expect(slugify('  Café — résumé  ')).toBe('cafe-resume');
    expect(slugify('C++ templates')).toBe('c-plus-plus-templates');
    expect(slugify('C# basics')).toBe('c-sharp-basics');
    expect(slugify('!!!')).toBe('');
  });
  it('property: output always matches the concepts.slug check constraint or is empty', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        const slug = slugify(s);
        expect(slug === '' || (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 80)).toBe(true);
      }),
    );
  });
});

function draft(overrides: Partial<CurriculumDraft> = {}): CurriculumDraft {
  return {
    title: 'Python for data analysis',
    description: 'For complete beginners who want to analyse spreadsheets with Python.',
    level_from: 0,
    level_to: 3,
    concepts: [
      { key: 'variables', name: 'Variables', summary: 'Named values.', difficulty: 1 },
      { key: 'loops', name: 'Loops', summary: 'Repeating work.', difficulty: 2 },
      { key: 'typing', name: 'Typing on a keyboard', summary: 'Basic computer use.', difficulty: 1 },
      { key: 'unused', name: 'Never used', summary: '', difficulty: 3 },
    ],
    assumed_prior_knowledge: ['typing'],
    prerequisites: [
      { concept: 'loops', requires: 'variables' },
      { concept: 'variables', requires: 'typing' },
    ],
    modules: [
      {
        title: 'Foundations',
        summary: 'Core building blocks.',
        milestone: false,
        lessons: [
          { title: 'Variables', kind: 'lesson', est_minutes: 20, objectives: [{ statement: 'Assign values to variables', bloom_level: 'apply', concepts: ['variables'] }] },
          { title: 'Loops', kind: 'lesson', est_minutes: 400, objectives: [{ statement: 'Repeat work with a for loop', bloom_level: 'apply', concepts: ['Loops'] }] },
        ],
      },
    ],
    ...overrides,
  };
}

describe('normalizeCurriculum', () => {
  it('accepts a coherent curriculum, clamps values and drops unused concepts', () => {
    const { curriculum, problems } = normalizeCurriculum(draft());
    expect(problems).toEqual([]);
    expect(curriculum.concepts.map((c) => c.slug).sort()).toEqual(['loops', 'typing', 'variables']);
    expect(curriculum.assumedSlugs).toEqual(['typing']);
    expect(curriculum.modules[0]!.lessons[1]!.estMinutes).toBe(120);
    expect(curriculum.estimatedMinutes).toBe(140);
    // Keys match after slugifying ("Loops" → "loops").
    expect(curriculum.modules[0]!.lessons[1]!.objectives[0]!.conceptSlugs).toEqual(['loops']);
    expect(curriculum.edges).toContainEqual({ from: 'variables', to: 'loops' });
  });

  it('flags prerequisites taught after the concept that needs them', () => {
    const d = draft();
    d.modules[0]!.lessons.reverse();
    const { problems } = normalizeCurriculum(d);
    expect(problems.some((p) => p.includes('taught before its prerequisite "variables"'))).toBe(true);
  });

  it('flags cycles, undeclared concepts and lessons without objectives', () => {
    const d = draft({
      prerequisites: [
        { concept: 'loops', requires: 'variables' },
        { concept: 'variables', requires: 'loops' },
        { concept: 'loops', requires: 'ghost' },
      ],
    });
    d.modules[0]!.lessons.push({ title: 'Empty', kind: 'review', est_minutes: 10, objectives: [] });
    const { problems } = normalizeCurriculum(d);
    expect(problems.join('\n')).toMatch(/form a cycle/);
    expect(problems.join('\n')).toMatch(/"ghost"/);
    expect(problems.join('\n')).toMatch(/Lesson "Empty" has no learning objectives/);
  });

  it('flags a prerequisite that is never taught nor assumed', () => {
    const { problems } = normalizeCurriculum(draft({ assumed_prior_knowledge: [] }));
    expect(problems.some((p) => p.includes('"typing" is never taught'))).toBe(true);
  });

  it('enforces size limits and an ordered level range', () => {
    const lesson = draft().modules[0]!.lessons[0]!;
    const big = draft({ level_from: 4, level_to: 1, modules: Array.from({ length: 14 }, (_, i) => ({ title: `M${i}`, summary: '', milestone: false, lessons: [lesson] })) });
    const { curriculum, problems } = normalizeCurriculum(big);
    expect(problems.some((p) => p.includes('at most 12 modules'))).toBe(true);
    expect(curriculum.modules).toHaveLength(12);
    expect(curriculum.levelTo).toBeGreaterThanOrEqual(curriculum.levelFrom);
  });
});

describe('pathRequestSchema', () => {
  it('requires a target above the current level and a meaningful topic', () => {
    expect(pathRequestSchema.safeParse({ topic: 'Statistics for A/B tests', currentLevel: '1', targetLevel: '3' }).success).toBe(true);
    expect(pathRequestSchema.safeParse({ topic: 'Statistics for A/B tests', currentLevel: '3', targetLevel: '3' }).success).toBe(false);
    expect(pathRequestSchema.safeParse({ topic: 'abc', currentLevel: '0', targetLevel: '1' }).success).toBe(false);
  });
});

describe('formatMinutes', () => {
  it('formats durations', () => {
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(150)).toBe('2 h 30 min');
  });
});
