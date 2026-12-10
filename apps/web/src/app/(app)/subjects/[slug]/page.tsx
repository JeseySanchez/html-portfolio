import { catalogueService, ServiceError } from '@lumen/core';
import { levelName } from '@lumen/core/domain';
import { Badge, Button } from '@lumen/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(slug: string) {
  const { user } = await requireOnboardedUser();
  return catalogueService.getSubjectOverview(serviceContext(), user.id, slug).catch((error) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { subject } = await load((await params).slug);
  return { title: subject.name };
}

export default async function SubjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { subject, goals, paths } = await load((await params).slug);
  const canPlan = aiEnabled();

  return (
    <>
      <Link href="/subjects" className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
        Subjects
      </Link>
      <h1 className="mt-4 text-3xl font-semibold">{subject.name}</h1>
      {subject.description && <p className="mt-3 max-w-[60ch] text-ink-muted">{subject.description}</p>}
      {canPlan && (
        <Button asChild className="mt-6">
          <Link href={`/paths/new?subject=${subject.id}`}>Plan a path in {subject.name}</Link>
        </Button>
      )}

      <div className="mt-12 grid gap-10 sm:grid-cols-2">
        <section aria-labelledby="your-paths">
          <h2 id="your-paths" className="text-lg font-semibold">
            Your paths
          </h2>
          {paths.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {paths.map((p) => (
                <li key={p.id}>
                  <Link href={`/paths/${p.id}`} className="text-accent underline-offset-4 hover:underline">
                    {p.title}
                  </Link>
                  {p.status === 'draft' && (
                    <Badge tone="mark" className="ml-2 align-middle">
                      Draft
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-ink-muted">You have no paths in {subject.name} yet.</p>
          )}
        </section>
        <section aria-labelledby="your-goals">
          <h2 id="your-goals" className="text-lg font-semibold">
            Your goals
          </h2>
          {goals.length > 0 ? (
            <ul className="mt-3 space-y-3">
              {goals.map((g) => (
                <li key={g.id}>
                  <span className="text-ink">{g.title}</span>
                  <span className="block text-sm text-ink-muted">
                    {levelName(g.current_level)} to {levelName(g.target_level)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-ink-muted">
              No goals in this subject.{' '}
              <Link href="/goals" className="text-accent underline-offset-4 hover:underline">
                Add a goal
              </Link>
            </p>
          )}
        </section>
      </div>
    </>
  );
}
