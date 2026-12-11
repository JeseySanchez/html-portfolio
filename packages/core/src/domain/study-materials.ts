/**
 * Study materials made from a notebook's sources (R4a, D-037). The chosen sources are read whole,
 * up to a cap (the owner's decision, 2026-12-22: about 100k tokens, roughly 200 pages).
 */

export const MATERIALS = {
  /** Characters of source text one material may read (about 100k tokens at ~4 characters a token). */
  inputCharsCap: 400_000,
  maxPerNotebook: 50,
  titleMaxChars: 200,
  focusMaxChars: 500,
  contentMaxChars: 200_000,
  /** Characters per page and per token, for the estimates shown before making a material. */
  charsPerPage: 2_000,
  charsPerToken: 4,
} as const;

export const STUDY_KIND_OPTIONS = [
  { value: 'summary', label: 'Summary', description: 'The main points, by theme.' },
  { value: 'study_guide', label: 'Study guide', description: 'Topic by topic, with questions to check yourself.' },
  { value: 'glossary', label: 'Glossary', description: 'Key terms and what they mean in your sources.' },
  { value: 'outline', label: 'Outline', description: 'The structure of the material at a glance.' },
  { value: 'comparison', label: 'Comparison', description: 'A table of how sources or ideas differ.' },
  { value: 'revision_sheet', label: 'Revision sheet', description: 'One page of what to remember for a test.' },
  { value: 'discussion', label: 'Discussion questions', description: 'Questions that make you think, not recall.' },
  { value: 'mind_map', label: 'Mind map', description: 'The central topic and its branches, as a diagram.' },
] as const;

export type StudyKindOption = (typeof STUDY_KIND_OPTIONS)[number]['value'];
export const STUDY_KIND_VALUES = STUDY_KIND_OPTIONS.map((k) => k.value) as [StudyKindOption, ...StudyKindOption[]];

export function studyKindLabel(kind: StudyKindOption): string {
  return STUDY_KIND_OPTIONS.find((k) => k.value === kind)?.label ?? 'Study material';
}

/** The default title: the kind, then the single source's title or the notebook's. */
export function defaultMaterialTitle(kind: StudyKindOption, notebookTitle: string, sourceTitles: string[]): string {
  const about = sourceTitles.length === 1 ? sourceTitles[0]! : notebookTitle;
  return `${studyKindLabel(kind)}: ${about}`.slice(0, MATERIALS.titleMaxChars).trim();
}

export interface SourceSize {
  id: string;
  chars: number;
}

/** What reading the chosen sources would send, and whether it fits under the cap. */
export function readingEstimate(chosen: SourceSize[]) {
  const chars = chosen.reduce((sum, s) => sum + s.chars, 0);
  return {
    chars,
    pages: Math.max(1, Math.round(chars / MATERIALS.charsPerPage)),
    tokens: Math.ceil(chars / MATERIALS.charsPerToken),
    fits: chars <= MATERIALS.inputCharsCap,
  };
}

/**
 * The sources picked by default: every ready source, in notebook order, while they fit under the
 * cap. A notebook larger than the cap starts with as many as fit, and the learner chooses.
 */
export function defaultSelection(sources: SourceSize[]): string[] {
  const picked: string[] = [];
  let total = 0;
  for (const s of sources) {
    if (total + s.chars > MATERIALS.inputCharsCap) continue;
    total += s.chars;
    picked.push(s.id);
  }
  return picked;
}
