import type { AiObserver, Embedder, TextModel } from '@lumen/ai';
import type { Db } from '@lumen/db';
import type { BlobStore } from '../storage';

export interface ServiceContext {
  db: Db;
  /** Builds a text model whose requests are reported to `observer`. Null when AI is not configured. */
  createTextModel: ((observer: AiObserver) => TextModel) | null;
  now: () => Date;
  /** File storage for Research Lab sources. Absent when Storage is not configured. */
  blobs?: BlobStore | null;
  /**
   * Embeddings for Research Lab search by meaning (D-035). `model` is fixed per deployment so stored
   * vectors and query vectors always match. Absent when no embedding key is configured; search then
   * matches words only.
   */
  embedder?: { model: string; create: (observer: AiObserver) => Embedder } | null;
}

export type ServiceErrorCode =
  | 'validation'
  | 'not_found'
  | 'not_onboarded'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'ai_unavailable'
  | 'ai_failed'
  | 'conflict';

export class ServiceError extends Error {
  constructor(
    public readonly code: ServiceErrorCode,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

/** Converts a Zod failure into a ServiceError with per-field messages. */
export function validationError(issues: { path: PropertyKey[]; message: string }[]): ServiceError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.') || '_form';
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return new ServiceError('validation', 'Please correct the highlighted fields.', fieldErrors);
}
