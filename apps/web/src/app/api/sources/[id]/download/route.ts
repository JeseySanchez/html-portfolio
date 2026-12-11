import { researchService, ServiceError } from '@lumen/core';
import { NextResponse } from 'next/server';
import { serviceContext } from '@/server/context';
import { getSessionUser } from '@/server/session';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Sends the learner to a five-minute signed link for their original file. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  try {
    const url = await researchService.getDownloadUrl(serviceContext(), user.id, id);
    return NextResponse.redirect(url, { status: 303, headers: NO_STORE });
  } catch (error) {
    if (error instanceof ServiceError) return NextResponse.json({ error: error.code }, { status: error.code === 'not_found' ? 404 : 409, headers: NO_STORE });
    console.error('[sources] download failed', error);
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
}
