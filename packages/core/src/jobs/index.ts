import { generateCurriculumJob, CURRICULUM_JOB } from '../services/curriculum';
import { generateLessonJob, LESSON_JOB } from '../services/lessons';
import { ASSESSMENT_JOB, generateAssessmentJob } from '../services/assessments';
import { FLASHCARDS_JOB, generateFlashcardsJob } from '../services/flashcards';
import type { JobHandler } from './runner';

export { JobError, runNextJob, type JobContext, type JobHandler, type RunnerOptions, type RunResult } from './runner';

/** Every background job the worker knows how to run, keyed by job kind. */
export const JOB_HANDLERS: Record<string, JobHandler> = {
  [CURRICULUM_JOB]: generateCurriculumJob,
  [LESSON_JOB]: generateLessonJob,
  [ASSESSMENT_JOB]: generateAssessmentJob,
  [FLASHCARDS_JOB]: generateFlashcardsJob,
};
