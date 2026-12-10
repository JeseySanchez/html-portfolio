/** Competency levels (PRD §6.2). Descriptors are generic; frameworks refine them per domain. */
export const LEVELS = [
  { value: 0, name: 'Absolute Beginner', description: 'No prior knowledge. Starting from zero.' },
  { value: 1, name: 'Foundations', description: 'Knows core vocabulary and the basic ideas.' },
  { value: 2, name: 'Beginner', description: 'Can solve simple, familiar problems with guidance.' },
  { value: 3, name: 'Intermediate', description: 'Works independently on typical problems.' },
  { value: 4, name: 'Advanced', description: 'Handles complex, unfamiliar problems and explains trade-offs.' },
  { value: 5, name: 'Expert / Professional', description: 'Performs to professional standards in the domain.' },
] as const;

export type Level = (typeof LEVELS)[number]['value'];

export function levelName(value: number): string {
  return LEVELS.find((l) => l.value === value)?.name ?? 'Unknown';
}
