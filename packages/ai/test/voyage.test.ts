import { describe, expect, it, vi } from 'vitest';
import { AiError, EMBEDDING_DIMENSIONS, VoyageEmbedder, embeddingCostUsd, type AiRequestRecord } from '../src';

const vector = (seed: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => ((i + seed) % 7) / 7);
const ok = (count: number, tokens = 42) =>
  new Response(JSON.stringify({ data: Array.from({ length: count }, (_, i) => ({ index: count - 1 - i, embedding: vector(count - 1 - i) })), usage: { total_tokens: tokens } }), { status: 200 });

describe('VoyageEmbedder', () => {
  it('sends documents with the model and dimension, keeps input order and reports usage', async () => {
    const fetch = vi.fn(async () => ok(2, 1_000_000));
    const records: AiRequestRecord[] = [];
    const e = new VoyageEmbedder({ apiKey: 'test-key', fetch, observer: (r) => void records.push(r) });
    const out = await e.embed(['one', 'two'], 'document', 'source_embedding');
    expect(out.vectors).toEqual([vector(0), vector(1)]);
    expect(out.tokens).toBe(1_000_000);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.voyageai.com/v1/embeddings');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    expect(JSON.parse(init.body as string)).toEqual({ input: ['one', 'two'], model: 'voyage-4', input_type: 'document', output_dimension: 1024, truncation: true });
    expect(records).toEqual([expect.objectContaining({ feature: 'source_embedding', provider: 'voyage', model: 'voyage-4', status: 'ok', costUsd: 0.06 })]);
    expect(records[0]!.usage.inputTokens).toBe(1_000_000);
  });

  it('retries a rate limit, then succeeds', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn().mockResolvedValueOnce(new Response('{"detail":"slow down"}', { status: 429 })).mockResolvedValueOnce(ok(1));
      const e = new VoyageEmbedder({ apiKey: 'k', fetch });
      const pending = e.embed(['q'], 'query', 'search_query_embedding');
      await vi.runAllTimersAsync();
      await expect(pending).resolves.toMatchObject({ tokens: 42 });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails without retrying on a rejected key, and records the failure', async () => {
    const fetch = vi.fn(async () => new Response('{"detail":"bad key"}', { status: 401 }));
    const records: AiRequestRecord[] = [];
    const e = new VoyageEmbedder({ apiKey: 'bad', fetch, observer: (r) => void records.push(r) });
    const error = await e.embed(['x'], 'query', 'search_query_embedding').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AiError);
    expect(error).toMatchObject({ code: 'auth', retryable: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(records).toEqual([expect.objectContaining({ status: 'error', errorCode: 'auth', costUsd: 0 })]);
  });

  it('rejects vectors of the wrong size or count', async () => {
    const short = vi.fn(async () => new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2, 3] }], usage: { total_tokens: 1 } })));
    await expect(new VoyageEmbedder({ apiKey: 'k', fetch: short }).embed(['x'], 'query', 'search_query_embedding')).rejects.toMatchObject({ code: 'invalid_output' });
    const missing = vi.fn(async () => ok(1));
    await expect(new VoyageEmbedder({ apiKey: 'k', fetch: missing }).embed(['x', 'y'], 'document', 'source_embedding')).rejects.toMatchObject({ code: 'invalid_output' });
  });

  it('makes no request for no input', async () => {
    const fetch = vi.fn();
    await expect(new VoyageEmbedder({ apiKey: 'k', fetch }).embed([], 'document', 'source_embedding')).resolves.toEqual({ vectors: [], tokens: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('embeddingCostUsd', () => {
  it('prices known models and is conservative for unknown ones', () => {
    expect(embeddingCostUsd('voyage-4-lite', 1_000_000)).toBe(0.02);
    expect(embeddingCostUsd('voyage-4-large', 500_000)).toBe(0.06);
    expect(embeddingCostUsd('voyage-9', 1_000_000)).toBeGreaterThanOrEqual(0.12);
  });
});
