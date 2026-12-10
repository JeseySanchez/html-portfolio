import { curriculumService, ServiceError } from '@lumen/core';
import { NextResponse } from 'next/server';
import { serviceContext } from '@/server/context';
import type { GenerationStatus } from '@/lib/generation-types';
import { toGenerationStatus } from '@/lib/paths';
import { getSessionUser } from '@/server/session';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Status of one of the signed-in learner's path generations, polled by the progress view. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  try {
    const job = await curriculumService.getGeneration(serviceContext(), user.id, id);
    const body: GenerationStatus = toGenerationStatus(job);
    return NextResponse.json(body, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
    console.error('[generations] status failed', error);
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
}
