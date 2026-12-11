import type { z } from 'zod';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Product features that call an AI model. Routing, quotas and the ledger are keyed by feature. */
export type AiFeature =
  | 'goal_refinement'
  | 'curriculum_generation'
  | 'lesson_generation'
  | 'tutor_chat'
  | 'assessment_generation'
  | 'short_answer_grading'
  | 'flashcard_generation'
  | 'tutor_signal_classifier'
  | 'source_embedding'
  | 'search_query_embedding';

/** Features served by a text model (embeddings have their own adapter). */
export type TextFeature = Exclude<AiFeature, 'source_embedding' | 'search_query_embedding'>;

export interface ChatTurn {
  /**
   * 'system' turns are mid-conversation operator instructions written by our server (never by the
   * learner), e.g. the tutor mode for the next answer. They keep the history append-only, so the
   * prompt cache keeps hitting.
   */
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface PromptPayload {
  /** Stable instructions. Placed first and cached. Never contains user-supplied text. */
  system: string;
  /**
   * Optional stable context (e.g. the lesson a tutor conversation is about), sent as a second system
   * block with its own cache breakpoint. Learner-editable text inside it must be wrapped with `untrusted()`.
   */
  context?: string;
  messages: ChatTurn[];
  /** Adds a cache breakpoint on the last message, so the next turn of a conversation reuses the history. */
  cacheConversation?: boolean;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** What every adapter reports per request, for the ledger (no prompt content). */
export interface AiRequestRecord {
  feature: AiFeature;
  provider: string;
  model: string;
  promptId: string;
  promptVersion: number;
  usage: AiUsage;
  costUsd: number;
  latencyMs: number;
  stopReason: string | null;
  status: 'ok' | 'error' | 'refused' | 'truncated' | 'invalid_output';
  errorCode: string | null;
}

export type AiErrorCode =
  | 'not_configured'
  | 'refused'
  | 'truncated'
  | 'invalid_output'
  | 'rate_limited'
  | 'overloaded'
  | 'auth'
  | 'bad_request'
  | 'network'
  | 'aborted'
  | 'unknown';

export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface StructuredRequest<S extends z.ZodType> {
  feature: TextFeature;
  promptId: string;
  promptVersion: number;
  payload: PromptPayload;
  schema: S;
  maxTokens?: number;
}

export interface TextStreamRequest {
  feature: TextFeature;
  promptId: string;
  promptVersion: number;
  payload: PromptPayload;
  maxTokens?: number;
  signal?: AbortSignal;
}

/** Called once per request with metadata for the ledger. Implemented by the services layer. */
export type AiObserver = (record: AiRequestRecord) => void | Promise<void>;

export interface TextModel {
  readonly provider: string;
  /** JSON output validated against `schema`. Throws AiError on refusal, truncation or invalid output. */
  generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<{ data: z.infer<S>; record: AiRequestRecord }>;
  /** Streams text deltas. The final record is delivered to the observer when the stream ends. */
  streamText(req: TextStreamRequest): AsyncIterable<string>;
}

export type EmbeddingInputType = 'document' | 'query';

/** Turns text into vectors for retrieval. Adapters report usage to their observer, like TextModel. */
export interface Embedder {
  readonly provider: string;
  readonly model: string;
  readonly dimensions: number;
  /** One vector per input, in order. Throws AiError on failure. */
  embed(texts: string[], inputType: EmbeddingInputType, feature: AiFeature): Promise<{ vectors: number[][]; tokens: number }>;
}
