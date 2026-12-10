// The learner model (F9, AI_SYSTEM §6.2, D-029). Pure and deterministic: the same evidence and
// clock always give the same estimate, and every estimate carries the reasons behind it.

export const EVIDENCE_TYPES = ['retrieval', 'assessment', 'application', 'explanation', 'transfer', 'tutor_signal'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

/** How much one item of each type counts. Lesson completion counts for nothing. */
export const EVIDENCE_WEIGHTS: Record<EvidenceType, number> = {
  assessment: 1.0,
  retrieval: 0.6,
  application: 1.2,
  explanation: 1.0,
  transfer: 1.5,
  tutor_signal: 0.3,
};
export const EVIDENCE_TYPE_BITS: Record<EvidenceType, number> = { retrieval: 1, assessment: 2, application: 4, explanation: 8, transfer: 16, tutor_signal: 32 };

export const MASTERY = {
  /** Prior belief before any evidence, and how many items it is worth. */
  prior: 0.3,
  priorWeight: 2,
  /** Evidence counts half as much after this many days. */
  halfLifeDays: 60,
  proficient: 0.7,
  proficientConfidence: 0.5,
  mastered: 0.85,
  /** A successful recall this long after first meeting the concept is needed for "mastered". */
  delayedRecallHours: 24,
  /** A question answered again within this window (a quick retake) counts for a quarter. */
  repeatWindowHours: 24,
  repeatFactor: 0.25,
} as const;

export type ConceptState = 'unseen' | 'introduced' | 'practicing' | 'proficient' | 'mastered';
export const CONCEPT_STATE_LABEL: Record<ConceptState, string> = {
  unseen: 'Not started',
  introduced: 'Introduced',
  practicing: 'Practising',
  proficient: 'Proficient',
  mastered: 'Mastered',
};

export type Evidence = { type: EvidenceType; outcome: number; weight: number; occurredAt: Date };

export type MasteryExplain = {
  /** One sentence for the interface. */
  summary: string;
  /** What still stands between this estimate and the next state. */
  missing: string[];
  /** Recent results that drive the estimate. */
  recent: { correct: number; total: number };
  /** True when the estimate fell below a level it had reached (shown as "needs review"). */
  needsReview: boolean;
};

export type MasteryEstimate = {
  mastery: number;
  confidence: number;
  state: Exclude<ConceptState, 'unseen' | 'introduced'>;
  evidenceTypes: number;
  evidenceCount: number;
  firstEvidenceAt: Date;
  lastEvidenceAt: Date;
  explain: MasteryExplain;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Weight of one quiz or test answer. */
export function responseWeight(opts: { difficulty: number; grader: 'auto' | 'ai'; repeated: boolean }) {
  const difficulty = opts.difficulty <= 1 ? 0.8 : opts.difficulty >= 3 ? 1.2 : 1;
  const grader = opts.grader === 'ai' ? 0.8 : 1;
  return round3(EVIDENCE_WEIGHTS.assessment * difficulty * grader * (opts.repeated ? MASTERY.repeatFactor : 1));
}

/**
 * The estimate for one concept from its evidence (any order).
 * - mastery: recency-weighted average of outcomes, shrunk towards a low prior when evidence is thin;
 *   multiplied by predicted recall when a memory model exists for the concept (F11).
 * - confidence: grows with the amount of recent evidence.
 * - state: practicing → proficient → mastered (needs two kinds of evidence and a delayed recall).
 */
export function estimateMastery(evidence: Evidence[], now: Date, opts: { retrievability?: number | null; previousState?: string | null } = {}): MasteryEstimate | null {
  if (evidence.length === 0) return null;
  const items = [...evidence].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  let weighted = 0;
  let total = 0;
  let types = 0;
  for (const e of items) {
    const ageDays = Math.max(0, (now.getTime() - e.occurredAt.getTime()) / DAY);
    const w = e.weight * 0.5 ** (ageDays / MASTERY.halfLifeDays);
    weighted += w * e.outcome;
    total += w;
    types |= EVIDENCE_TYPE_BITS[e.type];
  }
  const raw = (MASTERY.priorWeight * MASTERY.prior + weighted) / (MASTERY.priorWeight + total);
  const retention = opts.retrievability ?? 1;
  const mastery = round3(Math.min(1, Math.max(0, raw * retention)));
  const confidence = round3(1 - 1 / (1 + total));

  const first = items[0]!.occurredAt;
  const last = items.at(-1)!.occurredAt;
  const kinds = EVIDENCE_TYPES.filter((t) => types & EVIDENCE_TYPE_BITS[t]).length;
  const delayedRecall = items.some(
    (e) => (e.type === 'retrieval' || e.type === 'assessment') && e.outcome >= 0.6 && e.occurredAt.getTime() - first.getTime() >= MASTERY.delayedRecallHours * HOUR,
  );

  const proficient = mastery >= MASTERY.proficient && confidence >= MASTERY.proficientConfidence;
  const mastered = proficient && mastery >= MASTERY.mastered && kinds >= 2 && delayedRecall;
  const state = mastered ? 'mastered' : proficient ? 'proficient' : 'practicing';

  const recentItems = items.slice(-5);
  const recent = { correct: recentItems.filter((e) => e.outcome >= 0.6).length, total: recentItems.length };

  const missing: string[] = [];
  if (state !== 'mastered') {
    if (mastery < MASTERY.proficient) missing.push('more correct answers');
    else if (confidence < MASTERY.proficientConfidence) missing.push('a few more answers to be sure');
    if (state === 'proficient') {
      if (mastery < MASTERY.mastered) missing.push('consistently correct answers');
      if (kinds < 2) missing.push('practice in a second way, such as flashcards');
      if (!delayedRecall) missing.push('recalling it again a day or more later');
    }
  }
  const rank = { practicing: 0, proficient: 1, mastered: 2 } as const;
  const needsReview = opts.previousState != null && opts.previousState in rank && rank[state] < rank[opts.previousState as keyof typeof rank];

  const results = `${recent.correct} of your last ${recent.total} ${recent.total === 1 ? 'answer was' : 'answers were'} right`;
  const fading = retention < 0.9 ? ' Your memory of it is fading.' : '';
  const summary =
    state === 'mastered'
      ? `Mastered: ${results}, in more than one kind of practice, and you still remembered it later.${fading}`
      : state === 'proficient'
        ? `Proficient: ${results}. To count as mastered it still needs ${listJoin(missing)}.${fading}`
        : `Practising: ${results}. It needs ${listJoin(missing.length ? missing : ['more practice'])}.${fading}`;

  return {
    mastery,
    confidence,
    state,
    evidenceTypes: types,
    evidenceCount: items.length,
    firstEvidenceAt: first,
    lastEvidenceAt: last,
    explain: { summary, missing, recent, needsReview },
  };
}

function listJoin(parts: string[]) {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
