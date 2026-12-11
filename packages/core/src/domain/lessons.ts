import { z } from 'zod';

export const LESSON_ADJUSTMENTS = [
  { value: 'simpler', label: 'Simpler', hint: 'Smaller steps and everyday analogies' },
  { value: 'deeper', label: 'Go deeper', hint: 'More precision, reasoning and edge cases' },
  { value: 'more_examples', label: 'More examples', hint: 'Extra worked examples' },
  { value: 'fresh', label: 'Explain it differently', hint: 'Same goals, a new angle' },
] as const;
export type LessonAdjustment = (typeof LESSON_ADJUSTMENTS)[number]['value'];
export const lessonAdjustmentSchema = z.enum(['simpler', 'deeper', 'more_examples', 'fresh']);

/** Versions kept per lesson; a learner can rewrite a lesson this many times minus one. */
export const MAX_LESSON_VERSIONS = 6;

export const readingPreferencesSchema = z.object({
  readingFont: z.enum(['sans', 'serif']),
  readingWidth: z.enum(['narrow', 'standard', 'wide']),
  readingSpacing: z.enum(['standard', 'relaxed']),
  fontScale: z.coerce.number().min(0.85).max(1.5),
});
export type ReadingPreferencesInput = z.output<typeof readingPreferencesSchema>;

/** One reading heartbeat from the lesson page. Seconds are capped so a bad client cannot inflate time. */
export const lessonActivitySchema = z.object({
  seconds: z.coerce.number().int().min(0).max(120),
  position: z.coerce.number().min(0).max(1).nullable(),
});

/** Lessons of a path in reading order (module position, then lesson position). */
export function orderLessons<M extends { position: number; lessons: { id: string; position: number }[] }>(modules: M[]): (M['lessons'][number] & { module: M })[] {
  return [...modules]
    .sort((a, b) => a.position - b.position)
    .flatMap((m) => [...m.lessons].sort((a, b) => a.position - b.position).map((l) => ({ ...(l as M['lessons'][number]), module: m })));
}

/** The first lesson in order that is not completed; null when every lesson is done. */
export function nextLessonId(orderedIds: string[], completed: ReadonlySet<string>): string | null {
  return orderedIds.find((id) => !completed.has(id)) ?? null;
}

export type LessonLiveState =
  | { state: 'none' }
  | { state: 'queued'; jobId: string }
  | { state: 'generating'; jobId: string; content: string; progress: number }
  | { state: 'ready'; versionId: string | null }
  | { state: 'failed'; jobId: string; message: string };

interface JobLike {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  error_message: string | null;
}
interface VersionLike {
  id: string;
  status: 'generating' | 'ready' | 'failed';
  content_md: string;
}

/**
 * Where a lesson's content stands, from its latest generation job, that job's version and the
 * lesson's current version. A failed rewrite still leaves the previous version readable: the caller
 * shows `currentVersionId` alongside a failed state.
 */
export function lessonLiveState(job: JobLike | undefined, jobVersion: VersionLike | undefined, currentVersionId: string | null): LessonLiveState {
  if (job && (job.status === 'queued' || job.status === 'running')) {
    if (jobVersion && jobVersion.status === 'generating' && job.status === 'running') {
      return { state: 'generating', jobId: job.id, content: jobVersion.content_md, progress: job.progress };
    }
    return { state: 'queued', jobId: job.id };
  }
  if (job && job.status === 'failed') {
    return { state: 'failed', jobId: job.id, message: job.error_message ?? 'This lesson could not be written. Please try again.' };
  }
  if (currentVersionId) return { state: 'ready', versionId: currentVersionId };
  return { state: 'none' };
}

/** Normalises generated lesson Markdown: drops a leading title heading and surrounding whitespace. */
/** Lesson text without citation markers ([[3]], [[?]]), for prompts that use a lesson as context. */
export function withoutCitationMarkers(markdown: string): string {
  return markdown.replace(/ ?\[\[(?:\d+|\?)\]\]/g, '');
}

export function cleanLessonMarkdown(text: string): string {
  return text.replace(/^\s*#\s+[^\n]*\n+/, '').trim();
}

/** Rough share of the lesson written so far, for the progress bar (never shows 100 until done). */
export function writingProgress(words: number, targetWords: number): number {
  if (targetWords <= 0) return 10;
  return Math.max(10, Math.min(95, Math.round(10 + (words / targetWords) * 85)));
}

export function countWords(text: string): number {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}
