import type { AiUsage } from './types';

/** USD per million tokens. Source: Anthropic list prices (docs/AI_SYSTEM.md §9). */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /** 5-minute cache writes are billed at 1.25× input. */
  cacheWrite: number;
}

const PRICES: Record<string, ModelPrice> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // Possible server-side refusal-fallback targets.
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};

/** Used for an unknown model (e.g. a new fallback target) so spend is never under-counted. */
const CONSERVATIVE_PRICE: ModelPrice = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 };

export function estimateCostUsd(model: string, usage: AiUsage): number {
  const price = PRICES[model] ?? CONSERVATIVE_PRICE;
  const perToken = (perMillion: number) => perMillion / 1_000_000;
  const cost =
    usage.inputTokens * perToken(price.input) +
    usage.outputTokens * perToken(price.output) +
    usage.cacheReadTokens * perToken(price.cacheRead) +
    usage.cacheWriteTokens * perToken(price.cacheWrite);
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function hasPrice(model: string): boolean {
  return model in PRICES;
}
