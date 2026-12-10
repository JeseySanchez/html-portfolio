import 'server-only';
import { AnthropicTextModel } from '@lumen/ai';
import type { ServiceContext } from '@lumen/core';
import { db } from './db';
import { env } from './env';

export function serviceContext(): ServiceContext {
  const apiKey = env().ANTHROPIC_API_KEY;
  return {
    db: db(),
    createTextModel: apiKey ? (observer) => new AnthropicTextModel({ apiKey, observer }) : null,
    now: () => new Date(),
  };
}

export function aiEnabled(): boolean {
  return Boolean(env().ANTHROPIC_API_KEY);
}
