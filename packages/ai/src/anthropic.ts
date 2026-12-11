import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { FEATURE_ROUTES, type FeatureRoute } from './config';
import { estimateCostUsd } from './pricing';
import {
  AiError,
  type AiFeature,
  type TextFeature,
  type AiObserver,
  type AiRequestRecord,
  type AiUsage,
  type CitedBlock,
  type CitedStreamEvent,
  type CitedStreamRequest,
  type PromptPayload,
  type StructuredRequest,
  type TextModel,
  type TextStreamRequest,
} from './types';

/** Server-side refusal fallback (docs/AI_SYSTEM.md §1.2). */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export interface AnthropicTextModelOptions {
  apiKey: string;
  observer?: AiObserver;
  routes?: Record<TextFeature, FeatureRoute>;
  /** Injected in tests only. */
  client?: Anthropic;
}

type FinalMessage = Anthropic.Beta.Messages.BetaMessage;

export class AnthropicTextModel implements TextModel {
  readonly provider = 'anthropic';
  private readonly client: Anthropic;
  private readonly routes: Record<TextFeature, FeatureRoute>;
  private readonly observer: AiObserver | undefined;

  constructor(options: AnthropicTextModelOptions) {
    if (!options.client && !options.apiKey) throw new AiError('not_configured', 'Anthropic API key is not configured');
    this.client = options.client ?? new Anthropic({ apiKey: options.apiKey });
    this.routes = options.routes ?? FEATURE_ROUTES;
    this.observer = options.observer;
  }

  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<{ data: z.infer<S>; record: AiRequestRecord }> {
    const route = this.routes[req.feature];
    const started = Date.now();
    let message: FinalMessage | undefined;
    try {
      // Streaming + finalMessage avoids HTTP timeouts on large outputs; the result is identical.
      const stream = this.client.beta.messages.stream({
        ...this.baseParams(route, req.payload, req.maxTokens),
        output_config: { effort: route.effort, format: betaZodOutputFormat(req.schema) },
      });
      message = await stream.finalMessage();
    } catch (error) {
      await this.report(req, route.model, started, null, 'error', zeroUsage(), toAiError(error).code);
      throw toAiError(error);
    }

    this.assertUsableStop(message, req, started);
    const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let parsed: z.ZodSafeParseResult<z.infer<S>>;
    try {
      parsed = req.schema.safeParse(JSON.parse(text));
    } catch {
      parsed = { success: false } as z.ZodSafeParseResult<z.infer<S>>;
    }
    if (!parsed.success) {
      await this.report(req, message.model, started, message.stop_reason, 'invalid_output', usageOf(message), 'invalid_output');
      throw new AiError('invalid_output', 'The AI returned output that did not match the expected format');
    }
    const record = await this.report(req, message.model, started, message.stop_reason, 'ok', usageOf(message), null);
    return { data: parsed.data, record };
  }

  async *streamText(req: TextStreamRequest): AsyncIterable<string> {
    const route = this.routes[req.feature];
    const started = Date.now();
    let message: FinalMessage;
    let stream: ReturnType<typeof this.client.beta.messages.stream> | undefined;
    try {
      stream = this.client.beta.messages.stream(
        { ...this.baseParams(route, req.payload, req.maxTokens), output_config: { effort: route.effort } },
        req.signal ? { signal: req.signal } : undefined,
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
      }
      message = await stream.finalMessage();
    } catch (error) {
      const aiError = toAiError(error);
      // A stopped or failed stream was still billed for what it produced: record the usage so far.
      const partial = stream?.currentMessage;
      await this.report(req, partial?.model ?? route.model, started, null, 'error', partial ? usageOf(partial) : zeroUsage(), aiError.code);
      throw aiError;
    }
    this.assertUsableStop(message, req, started);
    await this.report(req, message.model, started, message.stop_reason, 'ok', usageOf(message), null);
  }

  async *streamCited(req: CitedStreamRequest): AsyncIterable<CitedStreamEvent> {
    const route = this.routes[req.feature];
    const started = Date.now();
    let message: FinalMessage;
    let stream: ReturnType<typeof this.client.beta.messages.stream> | undefined;
    const cache = { type: 'ephemeral' as const };
    const history = req.history.map((m) => ({ role: m.role, content: m.content }));
    const final = {
      role: 'user' as const,
      content: [
        ...req.results.map((r) => ({
          type: 'search_result' as const,
          source: r.source,
          title: r.title,
          content: r.blocks.map((text) => ({ type: 'text' as const, text })),
          citations: { enabled: true },
        })),
        { type: 'text' as const, text: req.question },
      ],
    };
    try {
      stream = this.client.beta.messages.stream(
        {
          model: route.model,
          max_tokens: req.maxTokens ?? route.maxTokens,
          system: [{ type: 'text' as const, text: req.system, cache_control: cache }],
          messages: [...history, final],
          output_config: { effort: route.effort },
          betas: [FALLBACK_BETA],
          fallbacks: 'default' as const,
        },
        req.signal ? { signal: req.signal } : undefined,
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
      }
      message = await stream.finalMessage();
    } catch (error) {
      const aiError = toAiError(error);
      const partial = stream?.currentMessage;
      await this.report(req, partial?.model ?? route.model, started, null, 'error', partial ? usageOf(partial) : zeroUsage(), aiError.code);
      throw aiError;
    }
    this.assertUsableStop(message, req, started);
    const blocks: CitedBlock[] = [];
    for (const block of message.content) {
      if (block.type !== 'text') continue;
      blocks.push({
        text: block.text,
        citations: (block.citations ?? []).flatMap((c) =>
          c.type === 'search_result_location'
            ? [{ resultIndex: c.search_result_index, startBlock: c.start_block_index, endBlock: c.end_block_index, citedText: c.cited_text }]
            : [],
        ),
      });
    }
    const record = await this.report(req, message.model, started, message.stop_reason, 'ok', usageOf(message), null);
    yield { type: 'done', blocks, record };
  }

  private baseParams(route: FeatureRoute, payload: PromptPayload, maxTokens: number | undefined) {
    const cache = { type: 'ephemeral' as const };
    // Stable system prompt first, cached; then stable context, cached; volatile content lives in messages (AI_SYSTEM.md §1.2).
    const system = [{ type: 'text' as const, text: payload.system, cache_control: cache }];
    if (payload.context) system.push({ type: 'text' as const, text: payload.context, cache_control: cache });
    const last = payload.messages.length - 1;
    const messages = payload.messages.map((m, i) =>
      payload.cacheConversation && i === last && m.role !== 'system'
        ? { role: m.role, content: [{ type: 'text' as const, text: m.content, cache_control: cache }] }
        : { role: m.role, content: m.content },
    );
    return {
      model: route.model,
      max_tokens: maxTokens ?? route.maxTokens,
      system,
      messages,
      betas: [FALLBACK_BETA],
      fallbacks: 'default' as const,
    };
  }

  /** Throws (after recording) when the response cannot be used. */
  private assertUsableStop(message: FinalMessage, req: StructuredRequest<z.ZodType> | TextStreamRequest | CitedStreamRequest, started: number) {
    if (message.stop_reason === 'refusal') {
      void this.report(req, message.model, started, 'refusal', 'refused', usageOf(message), 'refused');
      throw new AiError('refused', 'The AI declined this request');
    }
    if (message.stop_reason === 'max_tokens') {
      void this.report(req, message.model, started, 'max_tokens', 'truncated', usageOf(message), 'truncated');
      throw new AiError('truncated', 'The AI response was cut off before it finished', true);
    }
  }

  private async report(
    req: { feature: AiFeature; promptId: string; promptVersion: number },
    model: string,
    started: number,
    stopReason: string | null,
    status: AiRequestRecord['status'],
    usage: AiUsage,
    errorCode: string | null,
  ): Promise<AiRequestRecord> {
    const record: AiRequestRecord = {
      feature: req.feature,
      provider: this.provider,
      model,
      promptId: req.promptId,
      promptVersion: req.promptVersion,
      usage,
      costUsd: estimateCostUsd(model, usage),
      latencyMs: Date.now() - started,
      stopReason,
      status,
      errorCode,
    };
    try {
      await this.observer?.(record);
    } catch (error) {
      // Ledger failures must never break the learner's request; surface them in logs.
      console.error('[ai] observer failed', error);
    }
    return record;
  }
}

function zeroUsage(): AiUsage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

function usageOf(message: FinalMessage): AiUsage {
  const u = message.usage;
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new AiError('aborted', 'The request was stopped.');
  if (error instanceof Anthropic.RateLimitError) return new AiError('rate_limited', 'The AI service is busy. Please try again shortly.', true);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError)
    return new AiError('auth', 'The AI service rejected our credentials.');
  if (error instanceof Anthropic.BadRequestError) return new AiError('bad_request', 'The AI service rejected the request.');
  if (error instanceof Anthropic.InternalServerError) return new AiError('overloaded', 'The AI service is temporarily unavailable.', true);
  if (error instanceof Anthropic.APIConnectionError) return new AiError('network', 'Could not reach the AI service.', true);
  if (error instanceof Anthropic.APIError) return new AiError(error.status === 529 ? 'overloaded' : 'unknown', 'The AI service returned an error.', true);
  return new AiError('unknown', 'Unexpected AI error.');
}
