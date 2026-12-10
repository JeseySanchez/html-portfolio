'use client';
import { Button, Field, Input, Notice } from '@lumen/ui';
import { requestMagicLink, signInWithGoogle } from '@/app/sign-in/actions';
import { useFormAction } from '@/lib/use-form-action';

export function SignInForm({ next, googleEnabled }: { next: string; googleEnabled: boolean }) {
  const [state, onSubmit, pending] = useFormAction(requestMagicLink, { status: 'idle' });

  if (state.status === 'success') {
    return (
      <Notice tone="success" title="Check your email" className="mt-8">
        We sent a sign-in link to <strong className="text-ink">{state.data?.email}</strong>. It works once and expires in an hour.
      </Notice>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field label="Email address" error={state.status === 'error' ? state.fieldErrors?.email : undefined}>
          <Input name="email" type="email" autoComplete="email" inputMode="email" required placeholder="you@example.com" />
        </Field>
        {state.status === 'error' && !state.fieldErrors && <Notice tone="error">{state.message}</Notice>}
        <Button type="submit" size="lg" className="w-full" pending={pending}>
          Email me a sign-in link
        </Button>
      </form>
      {googleEnabled && (
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="secondary" size="lg" className="w-full">
            Continue with Google
          </Button>
        </form>
      )}
    </div>
  );
}
