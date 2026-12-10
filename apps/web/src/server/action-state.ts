import 'server-only';
import { ServiceError } from '@lumen/core';
import { unstable_rethrow } from 'next/navigation';

import type { ActionState } from '@/lib/action-state-types';
export type { ActionState };

/** Converts thrown errors into a form-friendly state. Unexpected errors are logged, never leaked. */
export function toErrorState(error: unknown): ActionState<never> {
  if (error instanceof ServiceError) {
    return { status: 'error', message: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
  }
  // Next.js signals redirect()/notFound() with thrown errors; let them propagate.
  unstable_rethrow(error);
  console.error('[action] unexpected error', error);
  return { status: 'error', message: 'Something went wrong on our side. Your changes were not saved. Please try again.' };
}

export function formObject(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') out[key] = value;
  return out;
}
