/**
 * Turns raw AI goal suggestions into safe, valid values (AI output is never trusted blindly:
 * docs/AI_SYSTEM.md §7).
 */
export interface RawGoalSuggestion {
  title: string;
  summary: string;
  subject_slug: string | null;
  current_level: number;
  target_level: number;
  first_milestones: string[];
  clarifying_question: string | null;
}

export interface GoalSuggestion {
  title: string;
  summary: string;
  subjectSlug: string | null;
  currentLevel: number;
  targetLevel: number;
  milestones: string[];
  clarifyingQuestion: string | null;
}

const clampLevel = (n: number) => (Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n))) : 0);
const clip = (s: string, max: number) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

export function normalizeGoalSuggestion(raw: RawGoalSuggestion, allowedSlugs: ReadonlySet<string>): GoalSuggestion {
  const currentLevel = clampLevel(raw.current_level);
  const targetLevel = Math.max(currentLevel, clampLevel(raw.target_level));
  const title = clip(raw.title, 120);
  return {
    title: title.length >= 3 ? title : 'My learning goal',
    summary: clip(raw.summary, 400),
    subjectSlug: raw.subject_slug && allowedSlugs.has(raw.subject_slug) ? raw.subject_slug : null,
    currentLevel,
    targetLevel,
    milestones: raw.first_milestones.map((m) => clip(m, 200)).filter((m) => m.length > 0).slice(0, 4),
    clarifyingQuestion: raw.clarifying_question ? clip(raw.clarifying_question, 300) : null,
  };
}
