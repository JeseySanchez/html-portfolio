import { learnerService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { UnderstandingList } from '@/components/learner/understanding';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(pathId: string) {
  const { user } = await requireOnboardedUser();
  if (!/^[0-9a-f-]{36}$/i.test(pathId)) notFound();
  try {
    return await learnerService.getPathUnderstanding(serviceContext(), user.id, pathId);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const view = await load((await params).id);
  return { title: `What you know: ${view.path.title}` };
}

export default async function UnderstandingPage({ params }: { params: Promise<{ id: string }> }) {
  const view = await load((await params).id);
  return (
    <>
      <Link href={`/paths/${view.path.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
        {view.path.title}
      </Link>
      <header className="mt-4 max-w-[68ch]">
        <h1 className="text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">What you know</h1>
        <p className="mt-3 text-ink-muted">
          Estimated from your quiz and test answers, with recent answers counting most. Reading a lesson doesn’t count; recalling it does. Mastered needs practice
          in more than one way and remembering it again a day or more later.
        </p>
      </header>
      <div className="mt-10 max-w-[68ch]">
        {view.concepts.length === 0 ? <p className="text-ink-muted">This path has no concepts listed yet.</p> : <UnderstandingList view={view} />}
      </div>
    </>
  );
}
