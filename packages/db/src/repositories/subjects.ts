import { sql } from 'kysely';
import type { Executor } from '../client';

export async function listSubjects(db: Executor, query?: string) {
  let q = db.selectFrom('subjects').select(['id', 'slug', 'name', 'description', 'icon', 'parent_id']).orderBy('position').orderBy('name');
  const term = query?.trim();
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    q = q.where((eb) => eb.or([eb('name', 'ilike', like), eb('description', 'ilike', like)]));
  }
  return q.execute();
}

export async function subjectExists(db: Executor, subjectId: string) {
  const row = await db.selectFrom('subjects').select(sql<number>`1`.as('one')).where('id', '=', subjectId).executeTakeFirst();
  return Boolean(row);
}

export async function getSubjectBySlug(db: Executor, slug: string) {
  return db.selectFrom('subjects').select(['id', 'slug', 'name', 'description', 'icon']).where('slug', '=', slug).executeTakeFirst();
}
