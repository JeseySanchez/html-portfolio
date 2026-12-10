'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { safeNextPath } from '@/lib/safe-next';
import type { ActionState } from '@/server/action-state';
import { env } from '@/server/env';
import { supabaseServer } from '@/server/supabase';

const emailSchema = z.email('Enter a valid email address').max(254);

export async function requestMagicLink(_prev: ActionState<{ email: string }>, form: FormData): Promise<ActionState<{ email: string }>> {
  const parsed = emailSchema.safeParse(String(form.get('email') ?? '').trim().toLowerCase());
  if (!parsed.success) return { status: 'error', message: 'Enter a valid email address.', fieldErrors: { email: ['Enter a valid email address'] } };
  const next = safeNextPath(form.get('next'));
  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.signInWithOtp({
      email: parsed.data,
      options: { emailRedirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: true },
    });
    if (error) {
      if (error.status === 429) return { status: 'error', message: 'Too many sign-in emails were requested. Wait a few minutes, then try again.' };
      console.error('[auth] signInWithOtp failed', error.status, error.code);
      return { status: 'error', message: 'We couldn’t send the sign-in email. Check the address and try again.' };
    }
  } catch (error) {
    console.error('[auth] sign-in unavailable', error);
    return { status: 'error', message: 'Sign-in is temporarily unavailable. Please try again in a few minutes.' };
  }
  return { status: 'success', data: { email: parsed.data } };
}

export async function signInWithGoogle(form: FormData) {
  if (!env().AUTH_GOOGLE_ENABLED) redirect('/sign-in');
  const next = safeNextPath(form.get('next'));
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect('/sign-in?error=oauth');
  redirect(data.url);
}
