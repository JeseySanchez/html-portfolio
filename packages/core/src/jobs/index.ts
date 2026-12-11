import { generateCurriculumJob, CURRICULUM_JOB } from '../services/curriculum';
import { generateLessonJob, LESSON_JOB } from '../services/lessons';
import { ASSESSMENT_JOB, generateAssessmentJob } from '../services/assessments';
import { FLASHCARDS_JOB, generateFlashcardsJob } from '../services/flashcards';
import { EMBED_JOB, INGEST_JOB, PURGE_JOB } from '../services/research';
import { embedSourceJob, enqueueMissingEmbeddings, ingestSourceJob, purgeStorageJob } from '../services/research-ingest';
import { generateMaterialJob, MATERIAL_JOB } from '../services/study-materials';
import { generateSourceCardsJob, generateSourceQuizJob, SOURCE_CARDS_JOB, SOURCE_QUIZ_JOB } from '../services/source-practice';
import { generateNotebookCourseJob, NOTEBOOK_COURSE_JOB } from '../services/notebook-courses';
import type { JobHandler } from './runner';

export { JobError, runNextJob, type JobContext, type JobHandler, type RunnerOptions, type RunResult } from './runner';

/** Every background job the worker knows how to run, keyed by job kind. */
export const JOB_HANDLERS: Record<string, JobHandler> = {
  [CURRICULUM_JOB]: generateCurriculumJob,
  [LESSON_JOB]: generateLessonJob,
  [ASSESSMENT_JOB]: generateAssessmentJob,
  [FLASHCARDS_JOB]: generateFlashcardsJob,
  [INGEST_JOB]: ingestSourceJob,
  [PURGE_JOB]: purgeStorageJob,
  [EMBED_JOB]: embedSourceJob,
  [MATERIAL_JOB]: generateMaterialJob,
  [SOURCE_CARDS_JOB]: generateSourceCardsJob,
  [SOURCE_QUIZ_JOB]: generateSourceQuizJob,
  [NOTEBOOK_COURSE_JOB]: generateNotebookCourseJob,
};

export { enqueueMissingEmbeddings };
