import { Badge, EmptyState, Notice } from '@lumen/ui';
import Link from 'next/link';
import { GenerationProgress } from '@/components/paths/generation-progress';
import type { CoursePanelView } from '@/lib/research-types';
import { CourseMaker } from './course-maker';

const made = (d: Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const lessons = (n: number) => `${n} ${n === 1 ? 'lesson' : 'lessons'}`;

/** A notebook's courses and the form that plans a new one (also shown by the design gallery). */
export function CourseBody({ view }: { view: CoursePanelView }) {
  const { courses, job } = view;
  const designing = job !== null && job.status !== 'failed';
  const blocked = !view.available
    ? 'Making courses isn’t available right now.'
    : designing
      ? 'Your course is being planned.'
      : view.busy
        ? 'Another learning path is being prepared. Start this one when it has finished.'
        : null;

  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${view.notebook.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {view.notebook.title}
        </Link>
        <h1 className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Course from your sources</h1>
        <p className="mt-2 text-ink-muted">
          Turn what you’ve collected into a learning path. Each lesson is written from the passages it teaches, cites them as it goes, and marks anything it adds beyond them.
        </p>
      </header>

      <div className="mt-8 grid max-w-5xl items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="lg:order-1">
          {view.sources.length === 0 ? (
            <EmptyState title="No sources ready yet">A course can be planned once a source in this notebook has finished processing.</EmptyState>
          ) : (
            <CourseMaker view={view} blocked={blocked} />
          )}
        </div>

        <section aria-labelledby="courses-heading" className="space-y-3 lg:order-2">
          <h2 id="courses-heading" className="text-lg font-semibold">
            Courses from this notebook
          </h2>
          {job?.status === 'failed' && <Notice tone="error">{job.errorMessage ?? 'The course couldn’t be planned. Try again.'}</Notice>}
          {designing && (
            <GenerationProgress jobId={job.id} initial={{ status: job.status, progress: job.progress, stage: job.stage, errorMessage: job.errorMessage, pathId: null }} onSuccess="refresh" label="Course progress" compact />
          )}
          {courses.length === 0 ? (
            !designing && <p className="text-ink-muted">No courses yet. You’ll review the plan before it starts, and lessons are written as you reach them.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {courses.map((c) => (
                <li key={c.id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <Link href={`/paths/${c.id}`} className="font-medium underline-offset-4 hover:underline">
                      {c.title}
                    </Link>
                    {c.status === 'draft' ? <Badge>Plan to review</Badge> : <Badge tone="accent">In progress</Badge>}
                  </div>
                  <p className="mt-0.5 text-sm text-ink-muted">
                    {lessons(c.lessonCount)}, made {made(c.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
