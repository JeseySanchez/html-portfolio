import { lessonsService, ServiceError } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { getSessionUser } from '@/server/session';

/**
 * Reading heartbeat: { seconds, position }. A route (not a server action) so the page can send the
 * last beat with `fetch(..., { keepalive: true })` while it unloads. Same-origin only.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }
  try {
    await lessonsService.recordActivity(serviceContext(), user.id, id, body);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (error instanceof ServiceError) {
      const status = error.code === 'not_found' ? 404 : error.code === 'validation' ? 400 : 409;
      return NextResponse.json({ error: error.code }, { status });
    }
    console.error('[lessons] activity failed', error);
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }
}
