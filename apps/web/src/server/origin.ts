import 'server-only';
import type { NextRequest } from 'next/server';
import { env } from './env';

/** CSRF protection for route handlers that change state (server actions have this built in). */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(env().APP_URL).origin;
  } catch {
    return false;
  }
}
