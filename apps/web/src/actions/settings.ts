'use server';
import { account } from '@lumen/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formObject, toErrorState, type ActionState } from '@/server/action-state';
import { serviceContext } from '@/server/context';
import { requireUser } from '@/server/session';
import { supabaseAdmin, supabaseServer } from '@/server/supabase';

export async function updateProfileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await account.updateProfile(serviceContext(), user.id, formObject(form));
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Profile saved' };
}

export async function updatePreferencesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const f = formObject(form);
  try {
    await account.updatePreferences(serviceContext(), user.id, {
      ...f,
      gamificationEnabled: f.gamificationEnabled === 'on',
      reducedMotion: f.reducedMotion === 'on',
    });
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Preferences saved' };
}

export async function deleteAccountAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await account.deleteAccount(serviceContext(), user.id, String(form.get('confirmation') ?? ''), async (id) => {
      const { error } = await supabaseAdmin().auth.admin.deleteUser(id);
      if (error) throw new Error(`auth delete failed: ${error.message}`);
    });
  } catch (error) {
    return toErrorState(error);
  }
  // The auth user no longer exists; clear the local session cookies.
  await (await supabaseServer()).auth.signOut({ scope: 'local' }).catch(() => undefined);
  redirect('/?deleted=1');
}
