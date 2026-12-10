import type { GenerationStatus } from './generation-types';

interface JobRow {
  status: GenerationStatus['status'];
  progress: number;
  stage: string | null;
  error_message: string | null;
  result_ref: Record<string, unknown> | null;
}

export function toGenerationStatus(job: JobRow): GenerationStatus {
  const ref = job.result_ref ?? {};
  return {
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    errorMessage: job.error_message,
    pathId: typeof ref.pathId === 'string' ? ref.pathId : null,
  };
}

export const LESSON_KIND_LABEL = { lesson: 'Lesson', exercise: 'Exercise', review: 'Review' } as const;

export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}
