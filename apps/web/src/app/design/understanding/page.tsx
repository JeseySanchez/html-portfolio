import type { PathUnderstanding } from '@lumen/core';
import { estimateMastery, type Evidence } from '@lumen/core/domain';
import { notFound } from 'next/navigation';
import { UnderstandingList, UnderstandingSummary } from '@/components/learner/understanding';

export const metadata = { title: 'What you know' };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = new Date('2026-12-20T12:00:00Z');
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const q = (outcome: number, d: number): Evidence => ({ type: 'assessment', outcome, weight: 1, occurredAt: ago(d) });
const c = (outcome: number, d: number): Evidence => ({ type: 'retrieval', outcome, weight: 0.6, occurredAt: ago(d) });

function concept(n: number, name: string, moduleId: string, lesson: string, evidence: Evidence[] | 'introduced' | 'unseen', previousState?: string): PathUnderstanding['concepts'][number] {
  const base = { id: id(n), name, summary: null, lesson: { id: id(n + 100), title: lesson }, moduleId };
  if (typeof evidence === 'string') return { ...base, state: evidence, label: evidence === 'unseen' ? 'Not started' : 'Introduced', mastery: null, explain: null };
  const e = estimateMastery(evidence, now, { previousState })!;
  const labels = { practicing: 'Practising', proficient: 'Proficient', mastered: 'Mastered' } as const;
  return { ...base, state: e.state, label: e.explain.needsReview ? 'Needs review' : labels[e.state], mastery: e.mastery, explain: e.explain };
}

function fixture(): PathUnderstanding {
  const m1 = id(1);
  const m2 = id(2);
  const concepts = [
    concept(11, 'Mean', m1, 'Mean and median', [q(1, 6), q(1, 6), q(1, 5), q(1, 5), q(1, 4), q(1, 4), c(1, 3), c(1, 2), c(1, 1), c(1, 0)]),
    concept(12, 'Median', m1, 'Mean and median', [q(1, 3), q(1, 2), q(1, 1), q(1, 0), q(1, 0)]),
    concept(13, 'Outliers', m1, 'Mean and median', [q(1, 4), q(0, 0), q(0, 0)], 'proficient'),
    concept(14, 'Range', m1, 'Measuring spread', [q(1, 0), q(0, 0)]),
    concept(15, 'Standard deviation', m2, 'Spread around the mean', 'introduced'),
    concept(16, 'Normal distribution', m2, 'The bell curve', 'unseen'),
  ];
  const counts = { unseen: 0, introduced: 0, practicing: 0, proficient: 0, mastered: 0 };
  for (const k of concepts) counts[k.state]++;
  return {
    path: { id: id(9), title: 'Statistics for everyday decisions', status: 'active' },
    modules: [
      { id: m1, title: 'Describing data' },
      { id: m2, title: 'Distributions' },
    ],
    concepts,
    counts,
  };
}

/** The learner model's view of a path, on fixed evidence. Not served in production. */
export default function UnderstandingDesignPage() {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  const view = fixture();
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold">What you know</h1>
      <UnderstandingSummary view={view} />
      <div className="mt-10">
        <UnderstandingList view={view} />
      </div>
    </main>
  );
}
