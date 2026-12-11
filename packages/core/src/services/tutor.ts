import {
  AiError,
  buildTutorPayload,
  tutorPrompt,
  type AiObserver,
  type AiRequestRecord,
} from '@lumen/ai';
import { asSystem, asUser, lessons, profiles, tutor } from '@lumen/db';
import {
  historyFromMessages,
  suggestedQuestions,
  TUTOR_CONVERSATION_LIMIT,
  TUTOR_STALE_REPLY_SEC,
  tutorFeedbackSchema,
  tutorMessageSchema,
  type TutorModeOption,
  withoutCitationMarkers,
} from '../domain';
import { assertAiAllowed, ledgerObserver } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid, loadOwnedLesson } from './lessons';

/** Events sent to the browser while an answer streams (one JSON object per line). */
export type TutorStreamEvent =
  | { type: 'start'; userMessageId: string; assistantMessageId: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; status: 'complete' | 'stopped' }
  | { type: 'error'; message: string };

/** How often the partial answer is saved, so a reload mid-answer shows what was written. */
const PARTIAL_WRITE_MS = 1500;
/** History loaded from the database; the prompt builder trims it further to its budget. */
const HISTORY_LOAD = 40;

function toTurn(m: {
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'complete' | 'stopped' | 'failed';
  mode: TutorModeOption;
  quote: string | null;
}) {
  return { role: m.role, content: m.content, status: m.status, mode: m.mode, quote: m.quote };
}

/** The conversation panel for a lesson: messages, starter questions and whether the tutor can answer. */
export async function getConversation(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  return asUser(ctx.db, userId, async (tx) => {
    const { ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const entry = ordered[index]!;
    const conversation = await tutor.findConversation(tx, userId, lessonId);
    const messages = conversation
      ? await tutor.listMessages(tx, conversation.id, TUTOR_CONVERSATION_LIMIT)
      : [];
    const staleBefore = ctx.now().getTime() - TUTOR_STALE_REPLY_SEC * 1000;
    return {
      available: ctx.createTextModel !== null,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        mode: m.mode,
        quote: m.quote,
        // An answer that stopped streaming long ago was abandoned; show it as failed.
        status:
          m.status === 'streaming' && m.created_at.getTime() < staleBefore
            ? ('failed' as const)
            : m.status,
        feedback: m.feedback,
      })),
      suggestions: suggestedQuestions(entry.title, entry.objectives[0]?.statement ?? null),
      full: messages.length >= TUTOR_CONVERSATION_LIMIT,
    };
  });
}
export type TutorConversationView = Awaited<ReturnType<typeof getConversation>>;

/**
 * Validates and stores the learner's question, then returns the answer as a stream of events.
 * Setup errors (validation, limits, a reply already in progress) throw ServiceError before streaming.
 */
export async function startTurn(
  ctx: ServiceContext,
  userId: string,
  lessonId: string,
  raw: unknown,
) {
  assertUuid(lessonId);
  const parsed = tutorMessageSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;

  const loaded = await asUser(ctx.db, userId, async (tx) => {
    const { tree, ordered, index } = await loadOwnedLesson(tx, userId, lessonId);
    const entry = ordered[index]!;
    const version = entry.current_version_id
      ? await lessons.getVersion(tx, entry.current_version_id)
      : undefined;
    if (!version || version.status !== 'ready')
      throw new ServiceError(
        'conflict',
        'The tutor is available once this lesson has been written.',
      );
    const prefs = await profiles.getPreferences(tx, userId);
    return {
      tree,
      entry,
      markdown: withoutCitationMarkers(version.content_md),
      style: prefs?.explanation_style ?? 'balanced',
    };
  });

  await assertAiAllowed(
    ctx,
    userId,
    'ai_tutor',
    'You have sent the tutor a lot of messages in the last hour. Please take a short break and try again.',
  );

  const { ids, stored } = await asSystem(ctx.db, async (tx) => {
    const conversation = await tutor.ensureConversation(tx, {
      userId,
      lessonId,
      pathId: loaded.tree.id,
    });
    await tutor.lockConversation(tx, conversation.id);
    await tutor.failStaleReplies(tx, conversation.id, TUTOR_STALE_REPLY_SEC);
    if (await tutor.activeReply(tx, conversation.id, TUTOR_STALE_REPLY_SEC)) {
      throw new ServiceError('conflict', 'The tutor is still answering your last message.');
    }
    if ((await tutor.countMessages(tx, conversation.id)) + 2 > TUTOR_CONVERSATION_LIMIT) {
      throw new ServiceError('conflict', 'This conversation is full. Clear it to start a new one.');
    }
    const stored = await tutor.listMessages(tx, conversation.id, HISTORY_LOAD);
    const ids = await tutor.startTurn(tx, {
      conversationId: conversation.id,
      userId,
      content: input.content,
      mode: input.mode,
      quote: input.quote,
      promptId: tutorPrompt.id,
      promptVersion: tutorPrompt.version,
    });
    return { ids, stored };
  });

  const history = [
    ...historyFromMessages(stored.map(toTurn)),
    { role: 'user' as const, content: input.content, mode: input.mode, quote: input.quote },
  ];
  const payload = buildTutorPayload(
    {
      pathTitle: loaded.tree.title,
      subjectName: loaded.tree.subject_name,
      moduleTitle: loaded.entry.module.title,
      lessonTitle: loaded.entry.title,
      objectives: loaded.entry.objectives.map((o) => o.statement),
      lessonMarkdown: loaded.markdown,
      goalTitle: loaded.tree.goal_title,
      levelFrom: loaded.tree.level_from,
      levelTo: loaded.tree.level_to,
      explanationStyle: loaded.style,
    },
    history,
  );

  async function* stream(signal?: AbortSignal): AsyncGenerator<TutorStreamEvent> {
    yield {
      type: 'start',
      userMessageId: ids.userMessageId,
      assistantMessageId: ids.assistantMessageId,
    };
    const messageId = ids.assistantMessageId;
    let record: AiRequestRecord | null = null;
    const ledger = ledgerObserver(ctx, userId);
    const observer: AiObserver = async (r) => {
      record = r;
      await ledger(r);
    };
    const finish = (content: string, status: 'complete' | 'stopped' | 'failed') => {
      const r = record as AiRequestRecord | null;
      return asSystem(ctx.db, (tx) =>
        tutor.finishReply(tx, messageId, {
          content,
          status,
          model: r?.model ?? null,
          inputTokens: r
            ? r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens
            : null,
          outputTokens: r?.usage.outputTokens ?? null,
        }),
      );
    };

    let text = '';
    let lastWrite = Date.now();
    try {
      if (!ctx.createTextModel) throw new AiError('not_configured', 'AI not configured');
      const deltas = ctx.createTextModel(observer).streamText({
        feature: tutorPrompt.feature,
        promptId: tutorPrompt.id,
        promptVersion: tutorPrompt.version,
        payload,
        signal,
      });
      for await (const delta of deltas) {
        text += delta;
        yield { type: 'delta', text: delta };
        if (Date.now() - lastWrite >= PARTIAL_WRITE_MS) {
          lastWrite = Date.now();
          await asSystem(ctx.db, (tx) => tutor.writePartialReply(tx, messageId, text));
        }
      }
      await finish(text, 'complete');
      yield { type: 'done', status: 'complete' };
    } catch (error) {
      if (error instanceof AiError && error.code === 'aborted') {
        await finish(text, 'stopped');
        yield { type: 'done', status: 'stopped' };
        return;
      }
      if (!(error instanceof AiError)) console.error('[tutor] reply failed', error);
      await finish(text, 'failed').catch((e) =>
        console.error('[tutor] could not record failure', e),
      );
      yield { type: 'error', message: tutorFailureMessage(error) };
    }
  }

  return { userMessageId: ids.userMessageId, assistantMessageId: ids.assistantMessageId, stream };
}

export function tutorFailureMessage(error: unknown): string {
  if (error instanceof AiError) {
    if (error.code === 'refused')
      return 'The tutor can’t help with that request. Try asking about the lesson in a different way.';
    if (error.code === 'truncated')
      return 'The answer was too long and was cut off. Ask for a shorter explanation.';
    if (error.code === 'not_configured') return 'The tutor is not available right now.';
    if (error.retryable) return 'The tutor is busy right now. Please try again in a moment.';
  }
  return 'The tutor couldn’t answer just now. Please try again.';
}

/** Thumbs up or down on an answer (or clears the rating). */
export async function setFeedback(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = tutorFeedbackSchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('validation', 'That rating could not be saved.');
  const ok = await asUser(ctx.db, userId, (tx) =>
    tutor.setFeedback(tx, parsed.data.messageId, parsed.data.feedback),
  );
  if (!ok) throw new ServiceError('not_found', 'That answer could not be found.');
}

/** Deletes the lesson's conversation. Refused while an answer is still being written. */
export async function clearConversation(ctx: ServiceContext, userId: string, lessonId: string) {
  assertUuid(lessonId);
  await asUser(ctx.db, userId, async (tx) => {
    const conversation = await tutor.findConversation(tx, userId, lessonId);
    if (!conversation) return;
    if (await tutor.activeReply(tx, conversation.id, TUTOR_STALE_REPLY_SEC)) {
      throw new ServiceError(
        'conflict',
        'Wait for the tutor to finish answering, then clear the conversation.',
      );
    }
    await tutor.deleteConversation(tx, userId, lessonId);
  });
}
