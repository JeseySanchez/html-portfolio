import { asUser, curriculum, goals, subjects } from '@lumen/db';
import { ServiceError, type ServiceContext } from './context';

export async function listSubjects(ctx: ServiceContext, userId: string, query?: string) {
  const term = query?.trim().slice(0, 100);
  return asUser(ctx.db, userId, (tx) => subjects.listSubjects(tx, term));
}

/** A subject with the learner's own goals and paths in it. */
export async function getSubjectOverview(ctx: ServiceContext, userId: string, slug: string) {
  return asUser(ctx.db, userId, async (tx) => {
    const subject = await subjects.getSubjectBySlug(tx, slug);
    if (!subject) throw new ServiceError('not_found', 'Subject not found');
    const [allGoals, allPaths] = await Promise.all([goals.listGoals(tx, userId, ['active', 'paused']), curriculum.listPaths(tx, userId, ['draft', 'active'])]);
    return {
      subject,
      goals: allGoals.filter((g) => g.subject_id === subject.id),
      paths: allPaths.filter((p) => p.subject_slug === subject.slug),
    };
  });
}
