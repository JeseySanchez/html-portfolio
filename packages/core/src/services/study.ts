import { profiles, study, type Executor } from '@lumen/db';
import { localDay } from '../domain';

// Adds to the learner's study day (F15, D-032). Call with a service-role (asSystem) executor: learners
// can't write study_days themselves.
export async function recordStudy(tx: Executor, userId: string, at: Date, add: study.StudyAdd) {
  const profile = await profiles.getProfile(tx, userId);
  await study.addStudy(tx, userId, localDay(at, profile?.timezone ?? 'UTC'), add);
}
