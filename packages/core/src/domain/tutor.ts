import { z } from 'zod';

export const TUTOR_MODE_OPTIONS = [
  { value: 'explain_simply', label: 'Explain simply', hint: 'Plain words and an everyday analogy' },
  { value: 'socratic', label: 'Socratic', hint: 'Guiding questions; no answers given away' },
  { value: 'step_by_step', label: 'Step by step', hint: 'Numbered steps, one at a time' },
  { value: 'real_world', label: 'Real-world examples', hint: 'Concrete situations from work and life' },
] as const;
export type TutorModeOption = (typeof TUTOR_MODE_OPTIONS)[number]['value'];
export const tutorModeSchema = z.enum(['explain_simply', 'socratic', 'step_by_step', 'real_world']);

export const TUTOR_MESSAGE_MAX = 2000;
export const TUTOR_QUOTE_MAX = 1200;
/** Messages kept per conversation before the learner has to clear it (bounds storage and context). */
export const TUTOR_CONVERSATION_LIMIT = 200;
/** An answer still "streaming" after this long was abandoned (server restart) and is marked failed. */
export const TUTOR_STALE_REPLY_SEC = 180;

export const tutorMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Write a question for the tutor.')
    .max(TUTOR_MESSAGE_MAX, `Keep your message under ${TUTOR_MESSAGE_MAX} characters.`),
  mode: tutorModeSchema,
  quote: z
    .string()
    .trim()
    .max(TUTOR_QUOTE_MAX * 4)
    .nullish()
    .transform((q) => (q ? q.slice(0, TUTOR_QUOTE_MAX) : null)),
});
export type TutorMessageInput = z.output<typeof tutorMessageSchema>;

export const tutorFeedbackSchema = z.object({
  messageId: z.uuid(),
  feedback: z.union([z.literal(1), z.literal(-1), z.null()]),
});

/** Starter questions shown in an empty conversation. */
export function suggestedQuestions(lessonTitle: string, firstObjective: string | null): string[] {
  const list = [`What is the most important idea in “${lessonTitle}”?`, 'Can you give me an example I could use at work?', 'Quiz me with one question on this lesson.'];
  if (firstObjective) list.splice(1, 0, `Help me ${firstObjective.charAt(0).toLowerCase()}${firstObjective.slice(1).replace(/\.$/, '')}.`);
  return list.slice(0, 3);
}

export interface StoredTurn {
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'complete' | 'stopped' | 'failed';
  mode: TutorModeOption;
  quote: string | null;
}

/**
 * Turns stored messages into model history: only exchanges where the tutor produced text are kept,
 * so the history always alternates learner/tutor. A stopped answer is kept with what was said.
 */
export function historyFromMessages(messages: StoredTurn[]) {
  const turns: { role: 'user' | 'assistant'; content: string; mode?: TutorModeOption; quote?: string | null }[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    const reply = messages[i + 1];
    if (m.role !== 'user' || !reply || reply.role !== 'assistant') continue;
    if (reply.status === 'failed' || reply.status === 'streaming' || reply.content.trim() === '') continue;
    turns.push({ role: 'user', content: m.content, mode: m.mode, quote: m.quote });
    turns.push({ role: 'assistant', content: reply.status === 'stopped' ? `${reply.content}\n\n[The learner stopped this answer here.]` : reply.content });
    i++;
  }
  return turns;
}
