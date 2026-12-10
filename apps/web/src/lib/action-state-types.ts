/** Shared with client components (types only; no server code). */
export type ActionState<T = undefined> =
  | { status: 'idle' }
  | { status: 'success'; message?: string; data?: T }
  | { status: 'error'; message: string; fieldErrors?: Record<string, string[]> };
