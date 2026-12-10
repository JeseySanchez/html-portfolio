import { z } from 'zod';

export const EXPLANATION_STYLES = [
  { value: 'simple', label: 'Keep it simple', hint: 'Plain language, one idea at a time.' },
  { value: 'balanced', label: 'Balanced', hint: 'Clear explanations with some depth.' },
  { value: 'detailed', label: 'Go deep', hint: 'Thorough explanations with nuance.' },
  { value: 'socratic', label: 'Ask me questions', hint: 'Guide me to the answer myself.' },
  { value: 'examples_first', label: 'Examples first', hint: 'Show concrete cases before theory.' },
] as const;

export const explanationStyleSchema = z.enum(['simple', 'balanced', 'detailed', 'socratic', 'examples_first']);
export const themeSchema = z.enum(['system', 'light', 'dark']);

const trimmed = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

export const levelSchema = z.coerce.number().int().min(0).max(5);

/** ISO date (YYYY-MM-DD) that is today or later, or empty → null. `today` comes from the caller. */
export const deadlineSchema = (today: string) =>
  z
    .union([z.literal(''), z.iso.date()])
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || v >= today, 'Deadline must be today or later');

export const goalInputSchema = (today: string) =>
  z
    .object({
      title: trimmed(3, 200, 'Goal'),
      description: z
        .string()
        .trim()
        .max(2000)
        .optional()
        .transform((v) => (v ? v : null)),
      subjectId: z
        .union([z.literal(''), z.uuid()])
        .optional()
        .transform((v) => (v ? v : null)),
      currentLevel: levelSchema,
      targetLevel: levelSchema,
      deadline: deadlineSchema(today),
    })
    .refine((g) => g.targetLevel >= g.currentLevel, {
      path: ['targetLevel'],
      message: 'Target level cannot be below your current level',
    });
export type GoalInput = z.output<ReturnType<typeof goalInputSchema>>;

export const preferencesInputSchema = z.object({
  explanationStyle: explanationStyleSchema,
  weeklyMinutesTarget: z.coerce.number().int().min(15).max(3000),
  sessionLengthMin: z.coerce.number().int().min(5).max(240),
  gamificationEnabled: z.coerce.boolean(),
  reducedMotion: z.coerce.boolean(),
  fontScale: z.coerce.number().min(0.85).max(1.5),
  theme: themeSchema,
  desiredRetention: z.coerce.number().min(0.8).max(0.95),
});
export type PreferencesInput = z.output<typeof preferencesInputSchema>;

export const profileInputSchema = z.object({
  displayName: trimmed(1, 80, 'Name'),
  timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, 'Unknown time zone'),
});
export type ProfileInput = z.output<typeof profileInputSchema>;

export const onboardingInputSchema = (today: string) =>
  z.object({
    displayName: trimmed(1, 80, 'Name'),
    timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, 'Unknown time zone'),
    /** MVP is adults-only (D-012). The learner must positively attest. */
    isAdult: z.literal(true, { error: 'You must confirm you are 18 or older to use Lumen during early access' }),
    explanationStyle: explanationStyleSchema,
    weeklyMinutesTarget: z.coerce.number().int().min(15).max(3000),
    sessionLengthMin: z.coerce.number().int().min(5).max(240),
    gamificationEnabled: z.coerce.boolean(),
    goal: goalInputSchema(today),
  });
export type OnboardingInput = z.output<ReturnType<typeof onboardingInputSchema>>;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Today's date (YYYY-MM-DD) in the given time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
