'use client';
import { startTransition, useActionState, type FormEvent } from 'react';

/**
 * Like useActionState, but submits through onSubmit so React does not reset the form after the
 * action (React 19 resets uncontrolled fields after every form action, which would wipe what the
 * learner typed when validation fails).
 */
export function useFormAction<S>(action: (state: Awaited<S>, form: FormData) => S | Promise<S>, initial: Awaited<S>) {
  const [state, dispatch, pending] = useActionState(action, initial);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => dispatch(form));
  };
  return [state, onSubmit, pending] as const;
}
