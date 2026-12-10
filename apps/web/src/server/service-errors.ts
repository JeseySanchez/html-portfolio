import { ServiceError } from '@lumen/core';
import { NextResponse } from 'next/server';

export const NO_STORE = { 'Cache-Control': 'no-store' };

const STATUS: Record<ServiceError['code'], number> = {
  validation: 400,
  not_found: 404,
  not_onboarded: 409,
  conflict: 409,
  rate_limited: 429,
  quota_exceeded: 429,
  ai_unavailable: 503,
  ai_failed: 502,
};

/** JSON error response for API routes. Service messages are written for learners; anything else is logged and hidden. */
export function errorResponse(error: unknown, scope: string) {
  if (error instanceof ServiceError) {
    return NextResponse.json({ error: error.code, message: error.message, fieldErrors: error.fieldErrors }, { status: STATUS[error.code], headers: NO_STORE });
  }
  console.error(`[${scope}] request failed`, error);
  return NextResponse.json({ error: 'unavailable', message: 'Something went wrong. Please try again.' }, { status: 503, headers: NO_STORE });
}

export async function readJson(request: Request): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false };
  }
}
