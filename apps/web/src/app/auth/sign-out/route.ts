import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/server/env';
import { supabaseServer } from '@/server/supabase';
import { isSameOrigin } from '@/server/origin';

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new NextResponse('Forbidden', { status: 403 });
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/', env().APP_URL), { status: 303 });
}
