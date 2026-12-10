import { catalogueService } from '@lumen/core';
import { Button, EmptyState, Input } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Subjects' };

export default async function SubjectsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { user } = await requireOnboardedUser();
  const q = ((await searchParams).q ?? '').slice(0, 100);
  const subjects = await catalogueService.listSubjects(serviceContext(), user.id, q);

  return (
    <>
      <h1 className="text-3xl font-semibold">Subjects</h1>
      <p className="mt-3 max-w-[60ch] text-ink-muted">Browse what you can learn. Pick a subject to see your goals and paths in it, or to plan a new path.</p>

      <form role="search" action="/subjects" className="mt-8 flex max-w-xl gap-2">
        <label htmlFor="subject-search" className="sr-only">
          Search subjects
        </label>
        <Input id="subject-search" name="q" type="search" defaultValue={q} placeholder="Search subjects, e.g. statistics" maxLength={100} />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {subjects.length > 0 ? (
        <>
          {q && (
            <p className="mt-6 text-sm text-ink-muted" role="status">
              {subjects.length === 1 ? '1 subject' : `${subjects.length} subjects`} match “{q}”.{' '}
              <Link href="/subjects" className="text-accent underline-offset-4 hover:underline">
                Show all
              </Link>
            </p>
          )}
          <ul className="mt-6 grid gap-x-10 sm:grid-cols-2">
            {subjects.map((s) => (
              <li key={s.id} className="border-b border-line">
                <Link href={`/subjects/${s.slug}`} className="group block py-4">
                  <span className="font-medium group-hover:text-accent group-hover:underline group-hover:underline-offset-4">{s.name}</span>
                  {s.description && <span className="mt-1 block text-sm text-ink-muted">{s.description}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          className="mt-8"
          title={`No subjects match “${q}”`}
          action={
            <Button asChild variant="secondary">
              <Link href="/subjects">Show all subjects</Link>
            </Button>
          }
        >
          Try a broader word. You can also plan a path for any topic, even if it isn’t listed here.
        </EmptyState>
      )}
    </>
  );
}
