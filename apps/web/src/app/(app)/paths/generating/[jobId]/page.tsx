import { curriculumService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { GenerationProgress } from '@/components/paths/generation-progress';
import { toGenerationStatus } from '@/lib/paths';
import { serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Preparing your path' };

export default async function GeneratingPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { user } = await requireOnboardedUser();
  const { jobId } = await params;
  const job = await curriculumService.getGeneration(serviceContext(), user.id, jobId).catch((error) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
  const status = toGenerationStatus(job);
  const fromSources = job.kind === 'notebook_course.generate';
  if (status.status === 'succeeded' && status.pathId) redirect(`/paths/${status.pathId}`);

  return (
    <>
      <h1 className="text-3xl font-semibold">{fromSources ? 'Preparing your course' : 'Preparing your learning path'}</h1>
      <p className="mt-3 max-w-[60ch] text-ink-muted">
        {fromSources
          ? 'Lumen is reading your sources, choosing what to teach from them, putting it in a sensible order and giving each lesson the passages it will be written from.'
          : 'Lumen is choosing the concepts you need, putting them in a sensible order and checking that nothing is taught before what it depends on.'}
      </p>
      <div className="mt-10 max-w-2xl">
        <GenerationProgress jobId={jobId} initial={status} />
      </div>
      <Link href="/paths" className="mt-8 inline-block text-sm text-accent underline-offset-4 hover:underline">
        Back to your paths
      </Link>
    </>
  );
}
