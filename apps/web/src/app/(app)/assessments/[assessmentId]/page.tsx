import 'katex/dist/katex.min.css';
import { assessmentsService, ServiceError } from '@lumen/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AssessmentBody } from '@/components/assessments/assessment-body';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(assessmentId: string) {
  const { user } = await requireOnboardedUser();
  try {
    return await assessmentsService.getAssessment(serviceContext(), user.id, assessmentId);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ assessmentId: string }> }): Promise<Metadata> {
  const view = await load((await params).assessmentId);
  return { title: view.assessment.title };
}

export default async function AssessmentPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const view = await load((await params).assessmentId);
  return <AssessmentBody view={view} canGenerate={aiEnabled()} />;
}
