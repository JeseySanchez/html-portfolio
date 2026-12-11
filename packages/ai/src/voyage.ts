import { AiError, type AiFeature, type AiObserver, type Embedder, type EmbeddingInputType } from './types';

/** USD per million tokens (Voyage list prices, December 2026; first 200M tokens per model are free). */
const VOYAGE_PRICES: Record<string, number> = {
  'voyage-4': 0.06,
  'voyage-4-lite': 0.02,
  'voyage-4-large': 0.12,
};
/** Unknown models are counted at a conservative price so spend is never under-counted. */
const CONSERVATIVE = 0.2;

export const VOYAGE_DEFAULT_MODEL = 'voyage-4';
export const EMBEDDING_DIMENSIONS = 1024;
/** Voyage accepts up to 1,000 inputs per request; batches stay far below its token limit too. */
export const EMBEDDING_BATCH = 64;

export function embeddingCostUsd(model: string, tokens: number) {
  return Math.round(tokens * ((VOYAGE_PRICES[model] ?? CONSERVATIVE) / 1_000_000) * 1_000_000) / 1_000_000;
}

interface VoyageResponse {
  data?: { embedding: number[]; index: number }[];
  usage?: { total_tokens?: number };
  model?: string;
}

/**
 * Voyage AI embeddings over its REST API (server and worker only; the key never reaches a browser).
 * Retries rate limits and server errors twice with backoff.
 */
export class VoyageEmbedder implements Embedder {
  readonly provider = 'voyage';
  readonly model: string;
  readonly dimensions = EMBEDDING_DIMENSIONS;

  constructor(
    private readonly opts: { apiKey: string; model?: string; observer?: AiObserver; fetch?: typeof fetch; baseUrl?: string; timeoutMs?: number },
  ) {
    this.model = opts.model ?? VOYAGE_DEFAULT_MODEL;
  }

  async embed(texts: string[], inputType: EmbeddingInputType, feature: AiFeature) {
    if (texts.length === 0) return { vectors: [], tokens: 0 };
    if (texts.length > 1000) throw new AiError('bad_request', 'Too many inputs for one embedding request.');
    const started = Date.now();
    let attempt = 0;
    for (;;) {
      attempt++;
      try {
        const result = await this.request(texts, inputType);
        await this.report(feature, result.tokens, started, 'ok', null);
        return result;
      } catch (error) {
        const ai = error instanceof AiError ? error : new AiError('network', error instanceof Error ? error.message : String(error), true);
        if (ai.retryable && attempt < 3) {
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
          continue;
        }
        await this.report(feature, 0, started, 'error', ai.code);
        throw ai;
      }
    }
  }

  private async request(texts: string[], inputType: EmbeddingInputType) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 30_000);
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(`${this.opts.baseUrl ?? 'https://api.voyageai.com'}/v1/embeddings`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.opts.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ input: texts, model: this.model, input_type: inputType, output_dimension: this.dimensions, truncation: true }),
        signal: controller.signal,
      });
    } catch (error) {
      throw new AiError('network', `Voyage request failed: ${error instanceof Error ? error.message : String(error)}`, true);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      if (res.status === 429) throw new AiError('rate_limited', `Voyage rate limit: ${detail}`, true);
      if (res.status === 401 || res.status === 403) throw new AiError('auth', 'Voyage rejected the API key.');
      if (res.status >= 500) throw new AiError('overloaded', `Voyage error ${res.status}: ${detail}`, true);
      throw new AiError('bad_request', `Voyage error ${res.status}: ${detail}`);
    }
    const body = (await res.json()) as VoyageResponse;
    const data = body.data ?? [];
    if (data.length !== texts.length) throw new AiError('invalid_output', `Voyage returned ${data.length} vectors for ${texts.length} inputs.`);
    const vectors: number[][] = new Array(texts.length);
    for (const item of data) {
      if (!Array.isArray(item.embedding) || item.embedding.length !== this.dimensions) throw new AiError('invalid_output', 'Voyage returned a vector of the wrong size.');
      vectors[item.index] = item.embedding;
    }
    return { vectors, tokens: body.usage?.total_tokens ?? 0 };
  }

  private async report(feature: AiFeature, tokens: number, started: number, status: 'ok' | 'error', errorCode: string | null) {
    await this.opts.observer?.({
      feature,
      provider: this.provider,
      model: this.model,
      promptId: 'embedding',
      promptVersion: 1,
      usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: embeddingCostUsd(this.model, tokens),
      latencyMs: Date.now() - started,
      stopReason: null,
      status,
      errorCode,
    });
  }
}
