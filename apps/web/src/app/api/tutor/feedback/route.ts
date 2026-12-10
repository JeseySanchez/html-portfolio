import { tutorService } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { errorResponse, NO_STORE, readJson } from '@/server/service-errors';
import { getSessionUser } from '@/server/session';

/** Rates a tutor answer: { messageId, feedback: 1 | -1 | null }. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const parsed = await readJson(request);
  if (!parsed.ok) return NextResponse.json({ error: 'validation' }, { status: 400, headers: NO_STORE });
  try {
    await tutorService.setFeedback(serviceContext(), user.id, parsed.body);
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, 'tutor');
  }
}
