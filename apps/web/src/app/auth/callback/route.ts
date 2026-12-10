import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/safe-next';
import { env } from '@/server/env';
import { supabaseServer } from '@/server/supabase';

const OTP_TYPES: EmailOtpType[] = ['magiclink', 'signup', 'email', 'invite', 'recovery', 'email_change'];

/** Completes sign-in from an emailed magic link (PKCE code or token hash) or an OAuth redirect. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get('next'));
  const base = env().APP_URL;
  const supabase = await supabaseServer();

  const code = params.get('code');
  const tokenHash = params.get('token_hash');
  const type = params.get('type') as EmailOtpType | null;

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  }
  return NextResponse.redirect(new URL(ok ? next : '/sign-in?error=link', base));
}
