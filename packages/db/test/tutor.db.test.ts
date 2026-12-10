import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asSystem, asUser, curriculum, tutor, type Db } from '../src';
import { createUser, testDb } from './helpers';

let db: Db;
let alice: string;
let bob: string;
let pathId: string;
let lessonId: string;

beforeAll(async () => {
  db = testDb();
  alice = await createUser(db);
  bob = await createUser(db);
  pathId = await asSystem(db, (tx) =>
    curriculum.insertPath(tx, {
      ownerId: alice,
      subjectId: null,
      goalId: null,
      title: 'Statistics basics',
      description: null,
      levelFrom: 0,
      levelTo: 2,
      estimatedMinutes: 20,
      generationJobId: null,
      promptId: 'curriculum',
      promptVersion: 1,
      model: 'm',
      prerequisiteConceptIds: [],
      modules: [
        {
          title: 'Describing data',
          summary: null,
          milestone: false,
          lessons: [{ title: 'Mean and median', kind: 'lesson', estMinutes: 20, objectives: [{ statement: 'Compute a mean', bloomLevel: 'apply', conceptIds: [] }] }],
        },
      ],
    }),
  );
  lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
});
afterAll(() => db.destroy());

async function turn(content: string) {
  return asSystem(db, async (tx) => {
    const conversation = await tutor.ensureConversation(tx, { userId: alice, lessonId, pathId });
    return { conversation, ...(await tutor.startTurn(tx, { conversationId: conversation.id, userId: alice, content, mode: 'socratic', quote: null, promptId: 'tutor', promptVersion: 1 })) };
  });
}

describe('tutor conversations', () => {
  it('keeps one conversation per lesson, orders a question before its answer, and finishes a reply once', async () => {
    const first = await turn('What is a mean?');
    const second = await asSystem(db, (tx) => tutor.ensureConversation(tx, { userId: alice, lessonId, pathId }));
    expect(second.id).toBe(first.conversation.id);

    expect(await asSystem(db, (tx) => tutor.activeReply(tx, first.conversation.id, 180))).toBeDefined();
    await asSystem(db, (tx) => tutor.writePartialReply(tx, first.assistantMessageId, 'Think about'));
    const done = await asSystem(db, (tx) =>
      tutor.finishReply(tx, first.assistantMessageId, { content: 'Think about sharing equally.', status: 'complete', model: 'm', inputTokens: 10, outputTokens: 5 }),
    );
    expect(done).toBe(true);
    // A finished reply can't be finished or overwritten again.
    expect(await asSystem(db, (tx) => tutor.finishReply(tx, first.assistantMessageId, { content: 'x', status: 'failed', model: null, inputTokens: null, outputTokens: null }))).toBe(false);
    await asSystem(db, (tx) => tutor.writePartialReply(tx, first.assistantMessageId, 'overwritten'));

    const messages = await asUser(db, alice, (tx) => tutor.listMessages(tx, first.conversation.id));
    expect(messages.map((m) => [m.role, m.content, m.status])).toEqual([
      ['user', 'What is a mean?', 'complete'],
      ['assistant', 'Think about sharing equally.', 'complete'],
    ]);
  });

  it('marks abandoned replies as failed', async () => {
    const t = await turn('And the median?');
    await db.updateTable('messages').set({ created_at: sql`now() - interval '10 minutes'` } as never).where('id', '=', t.assistantMessageId).execute();
    expect(await asSystem(db, (tx) => tutor.activeReply(tx, t.conversation.id, 180))).toBeUndefined();
    await asSystem(db, (tx) => tutor.failStaleReplies(tx, t.conversation.id, 180));
    const row = await db.selectFrom('messages').select('status').where('id', '=', t.assistantMessageId).executeTakeFirstOrThrow();
    expect(row.status).toBe('failed');
  });
});

describe('tutor row-level security', () => {
  it('lets learners read and rate only their own finished answers, and never write messages', async () => {
    const t = await turn('Why divide by n?');
    // Feedback on a reply that is still streaming is refused.
    expect(await asUser(db, alice, (tx) => tutor.setFeedback(tx, t.assistantMessageId, 1))).toBe(false);
    await asSystem(db, (tx) => tutor.finishReply(tx, t.assistantMessageId, { content: 'Because…', status: 'complete', model: 'm', inputTokens: 1, outputTokens: 1 }));
    expect(await asUser(db, alice, (tx) => tutor.setFeedback(tx, t.assistantMessageId, 1))).toBe(true);
    expect(await asUser(db, alice, (tx) => tutor.setFeedback(tx, t.userMessageId, 1))).toBe(false);
    expect(await asUser(db, bob, (tx) => tutor.setFeedback(tx, t.assistantMessageId, -1))).toBe(false);

    expect(await asUser(db, bob, (tx) => tutor.listMessages(tx, t.conversation.id))).toEqual([]);
    expect(await asUser(db, bob, (tx) => tutor.findConversation(tx, alice, lessonId))).toBeUndefined();

    // No direct writes: learners cannot forge tutor answers or edit what the tutor said.
    await expect(
      asUser(db, alice, (tx) =>
        tx.insertInto('messages').values({ conversation_id: t.conversation.id, user_id: alice, role: 'assistant', content: 'forged', mode: 'socratic' }).execute(),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, alice, (tx) => tx.updateTable('messages').set({ content: 'edited' }).where('id', '=', t.assistantMessageId).execute())).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asUser(db, alice, (tx) => tx.insertInto('conversations').values({ user_id: alice, lesson_id: lessonId, path_id: pathId }).execute()),
    ).rejects.toThrow(/permission denied/);

    // Bob can't delete Alice's conversation; Alice can, and it takes the messages with it.
    expect(await asUser(db, bob, (tx) => tutor.deleteConversation(tx, alice, lessonId))).toBe(false);
    expect(await asUser(db, alice, (tx) => tutor.deleteConversation(tx, alice, lessonId))).toBe(true);
    const left = await db.selectFrom('messages').select('id').where('conversation_id', '=', t.conversation.id).execute();
    expect(left).toEqual([]);
  });
});
