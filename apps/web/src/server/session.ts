import 'server-only';
import { account } from '@lumen/core';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { serviceContext } from './context';
import { supabaseServer } from './supabase';

export interface SessionUser {
  id: string;
  email: string | null;
}

/** The verified signed-in user (validated with Supabase Auth, not just read from the cookie). */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/sign-in');
  return user;
}

export const getAccount = cache(async (userId: string) => account.getAccountState(serviceContext(), userId));

/** For pages inside the app: signed in and onboarded, or redirected to the right step. */
export async function requireOnboardedUser() {
  const user = await requireUser();
  const state = await getAccount(user.id);
  if (!state.onboarded) redirect('/onboarding');
  return { user, ...state };
}
