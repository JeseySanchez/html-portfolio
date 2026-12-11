import { researchService, ServiceError } from '@lumen/core';
import { NextResponse } from 'next/server';
import { serviceContext } from '@/server/context';
import { getSessionUser } from '@/server/session';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** The notebook's sources and their processing status, polled while any are being processed. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  try {
    const sources = await researchService.getSourceStatuses(serviceContext(), user.id, id);
    return NextResponse.json({ sources }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
    console.error('[notebooks] source status failed', error);
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
}
