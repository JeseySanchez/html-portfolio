import { sql } from 'kysely';
import type { Executor } from '../client';

// Study time per day (F15, D-032). Written by service code only (asSystem).

export type StudyAdd = Partial<Record<'readingSeconds' | 'reviewSeconds' | 'assessmentSeconds' | 'reviews' | 'answers' | 'lessonsCompleted', number>>;

const SECONDS_CAP = 86_400;

/** Adds to the learner's row for `day` (YYYY-MM-DD in their time zone), creating it if needed. */
export async function addStudy(db: Executor, userId: string, day: string, add: StudyAdd) {
  const v = {
    reading_seconds: Math.max(0, Math.round(add.readingSeconds ?? 0)),
    review_seconds: Math.max(0, Math.round(add.reviewSeconds ?? 0)),
    assessment_seconds: Math.max(0, Math.round(add.assessmentSeconds ?? 0)),
    reviews: Math.max(0, add.reviews ?? 0),
    answers: Math.max(0, add.answers ?? 0),
    lessons_completed: Math.max(0, add.lessonsCompleted ?? 0),
  };
  if (Object.values(v).every((n) => n === 0)) return;
  await db
    .insertInto('study_days')
    .values({
      user_id: userId,
      day,
      reading_seconds: Math.min(SECONDS_CAP, v.reading_seconds),
      review_seconds: Math.min(SECONDS_CAP, v.review_seconds),
      assessment_seconds: Math.min(SECONDS_CAP, v.assessment_seconds),
      reviews: v.reviews,
      answers: v.answers,
      lessons_completed: v.lessons_completed,
    })
    .onConflict((oc) =>
      oc.columns(['user_id', 'day']).doUpdateSet({
        reading_seconds: sql`least(${SECONDS_CAP}, study_days.reading_seconds + ${v.reading_seconds})`,
        review_seconds: sql`least(${SECONDS_CAP}, study_days.review_seconds + ${v.review_seconds})`,
        assessment_seconds: sql`least(${SECONDS_CAP}, study_days.assessment_seconds + ${v.assessment_seconds})`,
        reviews: sql`study_days.reviews + ${v.reviews}`,
        answers: sql`study_days.answers + ${v.answers}`,
        lessons_completed: sql`study_days.lessons_completed + ${v.lessons_completed}`,
        updated_at: sql`now()`,
      }),
    )
    .execute();
}

/** Days from `from` to `to` inclusive (YYYY-MM-DD) that have a row, oldest first. */
export async function listDays(db: Executor, userId: string, from: string, to: string) {
  const rows = await db
    .selectFrom('study_days')
    .select(['day', 'reading_seconds', 'review_seconds', 'assessment_seconds', 'reviews', 'answers', 'lessons_completed'])
    .where('user_id', '=', userId)
    .where('day', '>=', from)
    .where('day', '<=', to)
    .orderBy('day')
    .execute();
  return rows.map((r) => ({
    day: r.day,
    seconds: r.reading_seconds + r.review_seconds + r.assessment_seconds,
    reviews: r.reviews,
    answers: r.answers,
    lessonsCompleted: r.lessons_completed,
  }));
}
