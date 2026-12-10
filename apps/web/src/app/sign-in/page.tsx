import { Notice } from '@lumen/ui';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/components/auth/sign-in-form';
import { Wordmark } from '@/components/shell/wordmark';
import { safeNextPath } from '@/lib/safe-next';
import { env } from '@/server/env';
import { getSessionUser } from '@/server/session';

export const metadata: Metadata = { title: 'Sign in' };

const errors: Record<string, string> = {
  link: 'That sign-in link is invalid or has expired. Request a new one below.',
  oauth: 'Google sign-in didn’t complete. Try again, or use your email instead.',
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await getSessionUser()) redirect(next);
  const errorMessage = params.error ? errors[params.error] : undefined;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-6">
      <Wordmark />
      <main className="flex flex-1 flex-col justify-center pb-24">
        <h1 className="text-3xl font-semibold">Sign in to Lumen</h1>
        <p className="mt-3 text-ink-muted">We’ll email you a link to sign in. New here? The same link creates your account.</p>
        {errorMessage && (
          <Notice tone="error" className="mt-6">
            {errorMessage}
          </Notice>
        )}
        <SignInForm next={next} googleEnabled={env().AUTH_GOOGLE_ENABLED} />
      </main>
    </div>
  );
}
