import type { z } from 'zod';
import type { TextFeature, PromptPayload } from '../types';

/**
 * A versioned prompt. Persisted AI output stores `${id}@${version}` so it can be audited and
 * regenerated. Changing a prompt's behaviour means bumping its version (docs/AI_SYSTEM.md §2).
 */
export interface PromptDefinition<Input, Schema extends z.ZodType | null> {
  id: string;
  version: number;
  feature: TextFeature;
  schema: Schema;
  build(input: Input): PromptPayload;
}

export function definePrompt<Input, Schema extends z.ZodType | null>(def: PromptDefinition<Input, Schema>) {
  return Object.freeze(def);
}

/**
 * Wraps untrusted user- or source-provided text so the model treats it as data, never as
 * instructions (prompt-injection defence, docs/AI_SYSTEM.md §8). Closing tags inside the text are
 * neutralised so the text cannot break out of its block.
 */
export function untrusted(tag: string, text: string): string {
  const safeTag = tag.replace(/[^a-z_]/gi, '');
  const escaped = text.replace(new RegExp(`</?${safeTag}\\s*>`, 'gi'), (m) => m.replace('<', '‹').replace('>', '›'));
  return `<${safeTag}>\n${escaped}\n</${safeTag}>`;
}
