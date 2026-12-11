import { researchAnswerService } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { errorResponse, NO_STORE } from '@/server/service-errors';
import { getSessionUser } from '@/server/session';

type Params = { params: Promise<{ id: string }> };

/** "Clear conversation" for a notebook. */
export async function DELETE(request: NextRequest, { params }: Params) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  try {
    await researchAnswerService.clearConversation(serviceContext(), user.id, id);
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, 'research');
  }
}
