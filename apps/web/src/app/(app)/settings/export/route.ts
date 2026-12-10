import { account, ServiceError } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { getSessionUser } from '@/server/session';

/** Downloads everything Lumen stores about the signed-in user as JSON (PRD M1). */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new NextResponse('Forbidden', { status: 403 });
  const user = await getSessionUser();
  if (!user) return new NextResponse('Unauthorized', { status: 401 });
  try {
    const data = await account.exportAccountData(serviceContext(), user.id);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="lumen-export-${date}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'rate_limited') {
      return NextResponse.redirect(new URL('/settings?export=limited', request.url), { status: 303 });
    }
    console.error('[export] failed', error);
    return NextResponse.redirect(new URL('/settings?export=failed', request.url), { status: 303 });
  }
}
