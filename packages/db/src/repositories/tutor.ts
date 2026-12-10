import { sql } from 'kysely';
import type { Executor } from '../client';
import type { MessageStatus, TutorModeValue } from '../schema';

// Conversations and messages are written by services (asSystem) and read by owners through RLS.
// Feedback and "Clear conversation" run as the learner (asUser).

const CONVERSATION_COLUMNS = ['id', 'user_id', 'lesson_id', 'path_id', 'created_at', 'updated_at'] as const;
const MESSAGE_COLUMNS = ['id', 'role', 'content', 'mode', 'quote', 'status', 'feedback', 'created_at'] as const;

export async function findConversation(db: Executor, userId: string, lessonId: string) {
  return db
    .selectFrom('conversations')
    .select(CONVERSATION_COLUMNS)
    .where('user_id', '=', userId)
    .where('lesson_id', '=', lessonId)
    .executeTakeFirst();
}

/** Returns the learner's conversation for a lesson, creating it on the first message. */
export async function ensureConversation(db: Executor, input: { userId: string; lessonId: string; pathId: string }) {
  await db
    .insertInto('conversations')
    .values({ user_id: input.userId, lesson_id: input.lessonId, path_id: input.pathId })
    .onConflict((oc) => oc.columns(['user_id', 'lesson_id']).doNothing())
    .execute();
  const row = await findConversation(db, input.userId, input.lessonId);
  if (!row) throw new Error('conversation not found after insert');
  return row;
}

/** Locks the conversation row so only one tutor turn can start at a time. */
export async function lockConversation(db: Executor, conversationId: string) {
  await db.selectFrom('conversations').select('id').where('id', '=', conversationId).forUpdate().executeTakeFirst();
}

/** The newest `limit` messages, oldest first. */
export async function listMessages(db: Executor, conversationId: string, limit = 100) {
  const rows = await db
    .selectFrom('messages')
    .select(MESSAGE_COLUMNS)
    .where('conversation_id', '=', conversationId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();
  return rows.reverse();
}

export async function countMessages(db: Executor, conversationId: string) {
  const row = await db.selectFrom('messages').select((eb) => eb.fn.countAll<number>().as('n')).where('conversation_id', '=', conversationId).executeTakeFirst();
  return Number(row?.n ?? 0);
}

/** An assistant answer still being written, if it started less than `staleAfterSec` seconds ago. */
export async function activeReply(db: Executor, conversationId: string, staleAfterSec: number) {
  return db
    .selectFrom('messages')
    .select(['id', 'created_at'])
    .where('conversation_id', '=', conversationId)
    .where('status', '=', 'streaming')
    .where('created_at', '>', sql<Date>`now() - make_interval(secs => ${staleAfterSec})`)
    .executeTakeFirst();
}

/** Marks answers that never finished (the server stopped mid-stream) as failed. */
export async function failStaleReplies(db: Executor, conversationId: string, staleAfterSec: number) {
  await db
    .updateTable('messages')
    .set({ status: 'failed' })
    .where('conversation_id', '=', conversationId)
    .where('status', '=', 'streaming')
    .where('created_at', '<=', sql<Date>`now() - make_interval(secs => ${staleAfterSec})`)
    .execute();
}

export interface StartTurnInput {
  conversationId: string;
  userId: string;
  content: string;
  mode: TutorModeValue;
  quote: string | null;
  promptId: string;
  promptVersion: number;
}

/** Stores the learner's message and an empty assistant message that the answer streams into. */
export async function startTurn(db: Executor, input: StartTurnInput) {
  const user = await db
    .insertInto('messages')
    .values({
      conversation_id: input.conversationId,
      user_id: input.userId,
      role: 'user',
      content: input.content,
      mode: input.mode,
      quote: input.quote,
      status: 'complete',
    })
    .returning(['id'])
    .executeTakeFirstOrThrow();
  const assistant = await db
    .insertInto('messages')
    .values({
      conversation_id: input.conversationId,
      user_id: input.userId,
      role: 'assistant',
      mode: input.mode,
      status: 'streaming',
      prompt_id: input.promptId,
      prompt_version: input.promptVersion,
    })
    .returning(['id'])
    .executeTakeFirstOrThrow();
  await db.updateTable('conversations').set({ updated_at: sql`now()` }).where('id', '=', input.conversationId).execute();
  return { userMessageId: user.id, assistantMessageId: assistant.id };
}

export async function writePartialReply(db: Executor, messageId: string, content: string) {
  await db.updateTable('messages').set({ content }).where('id', '=', messageId).where('status', '=', 'streaming').execute();
}

export interface FinishReplyInput {
  content: string;
  status: Exclude<MessageStatus, 'streaming'>;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export async function finishReply(db: Executor, messageId: string, input: FinishReplyInput) {
  const row = await db
    .updateTable('messages')
    .set({
      content: input.content,
      status: input.status,
      model: input.model,
      input_tokens: input.inputTokens,
      output_tokens: input.outputTokens,
    })
    .where('id', '=', messageId)
    .where('status', '=', 'streaming')
    .returning('id')
    .executeTakeFirst();
  return Boolean(row);
}

/** Rates an answer. Runs as the learner: RLS limits it to their own finished assistant messages. */
export async function setFeedback(db: Executor, messageId: string, feedback: -1 | 1 | null) {
  const row = await db.updateTable('messages').set({ feedback }).where('id', '=', messageId).returning('id').executeTakeFirst();
  return Boolean(row);
}

/** Deletes the conversation and its messages. Runs as the learner (RLS: own rows only). */
export async function deleteConversation(db: Executor, userId: string, lessonId: string) {
  const row = await db.deleteFrom('conversations').where('user_id', '=', userId).where('lesson_id', '=', lessonId).returning('id').executeTakeFirst();
  return Boolean(row);
}
