import { tutorService } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { errorResponse, NO_STORE } from '@/server/service-errors';
import { getSessionUser } from '@/server/session';

type Params = { params: Promise<{ lessonId: string }> };

/** The learner's tutor conversation for a lesson. */
export async function GET(_request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { lessonId } = await params;
  try {
    return NextResponse.json(await tutorService.getConversation(serviceContext(), user.id, lessonId), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, 'tutor');
  }
}

/** "Clear conversation". */
export async function DELETE(request: NextRequest, { params }: Params) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { lessonId } = await params;
  try {
    await tutorService.clearConversation(serviceContext(), user.id, lessonId);
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, 'tutor');
  }
}
