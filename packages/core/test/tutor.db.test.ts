import { randomUUID } from 'node:crypto';
import { AiError, type AiObserver, type PromptPayload, type TextModel } from '@lumen/ai';
import { asSystem, createDb, curriculum, jobs, lessons, type Db } from '@lumen/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ServiceError, tutorService, type ServiceContext, type TutorStreamEvent } from '../src';

let db: Db;
const now = new Date('2026-12-13T12:00:00Z');

async function newUser() {
  const id = randomUUID();
  await db.insertInto('auth.users').values({ id, email: `${id}@example.test` }).execute();
  return id;
}

type Script = string | AiError | { text: string; abortAfter: number };

/** Test-only streaming TextModel double (D-014). Records each request payload. */
function scripted(outputs: Script[]) {
  const payloads: PromptPayload[] = [];
  const factory = (observer: AiObserver): TextModel => ({
    provider: 'test',
    async generateStructured() {
      throw new Error('not used');
    },
    async *streamText(req) {
      const next = outputs.shift();
      if (next === undefined) throw new Error('scripted model ran out of outputs');
      payloads.push(req.payload);
      if (next instanceof AiError) throw next;
      const text = typeof next === 'string' ? next : next.text;
      const chunks = text.match(/[\s\S]{1,12}/g) ?? [];
      for (const [i, chunk] of chunks.entries()) {
        if (typeof next !== 'string' && i === next.abortAfter) throw new AiError('aborted', 'stopped');
        yield chunk;
      }
      await observer({
        feature: req.feature,
        provider: 'test',
        model: 'claude-opus-5-5',
        promptId: req.promptId,
        promptVersion: req.promptVersion,
        usage: { inputTokens: 200, outputTokens: 50, cacheReadTokens: 4000, cacheWriteTokens: 0 },
        costUsd: 0.003,
        latencyMs: 5,
        stopReason: 'end_turn',
        status: 'ok',
        errorCode: null,
      });
    },
  });
  return { factory, payloads };
}

const ctx = (createTextModel: ServiceContext['createTextModel'] = null): ServiceContext => ({ db, createTextModel, now: () => now });

/** A started path whose first lesson has a ready version. */
async function readyLesson(owner: string, withContent = true) {
  const pathId = await asSystem(db, async (tx) => {
    const id = await curriculum.insertPath(tx, {
      ownerId: owner,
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
    });
    await curriculum.setPathStatus(tx, id, 'active', now);
    await curriculum.enroll(tx, owner, id, null);
    return id;
  });
  const lessonId = (await db.selectFrom('lessons').select('id').where('path_id', '=', pathId).executeTakeFirstOrThrow()).id;
  if (withContent) {
    await asSystem(db, async (tx) => {
      const job = await jobs.enqueueJob(tx, { userId: owner, kind: 'lesson.generate', payload: {}, idempotencyKey: `k:${lessonId}`, targetId: lessonId });
      const v = await lessons.startVersion(tx, { lessonId, pathId, jobId: job.id, adjustment: null, promptId: 'lesson', promptVersion: 1 });
      await lessons.finishVersion(tx, v, '## The mean\n\nAdd the values and divide by how many there are.', 'm');
    });
  }
  return { pathId, lessonId };
}

async function collect(stream: AsyncIterable<TutorStreamEvent>) {
  const events: TutorStreamEvent[] = [];
  for await (const e of stream) events.push(e);
  return events;
}
const textOf = (events: TutorStreamEvent[]) => events.flatMap((e) => (e.type === 'delta' ? [e.text] : [])).join('');

beforeAll(() => {
  db = createDb({ connectionString: inject('databaseUrl'), max: 4 });
});
afterAll(() => db.destroy());

describe('tutor turns', () => {
  it('streams an answer, stores both messages, and sends history and the lesson as context', async () => {
    const user = await newUser();
    const { lessonId } = await readyLesson(user);
    const model = scripted(['What do you get if you share 10 sweets between 2 people?', 'Yes, 5. That is the mean.']);
    const c = ctx(model.factory);

    const empty = await tutorService.getConversation(c, user, lessonId);
    expect(empty.messages).toEqual([]);
    expect(empty.available).toBe(true);
    expect(empty.suggestions.length).toBeGreaterThan(0);

    const first = await tutorService.startTurn(c, user, lessonId, { content: '  What is a mean?  ', mode: 'socratic', quote: 'divide by how many' });
    const events = await collect(first.stream());
    expect(events[0]).toMatchObject({ type: 'start', assistantMessageId: first.assistantMessageId });
    expect(events.at(-1)).toEqual({ type: 'done', status: 'complete' });
    expect(textOf(events)).toBe('What do you get if you share 10 sweets between 2 people?');

    const p1 = model.payloads[0]!;
    expect(p1.context).toContain('<lesson>');
    expect(p1.context).toContain('Add the values and divide');
    expect(p1.messages.at(-2)).toMatchObject({ role: 'system', content: expect.stringContaining('Socratic') });
    expect(p1.messages.at(-1)!.content).toContain('<quoted_passage>');
    expect(p1.messages.at(-1)!.content).toContain('What is a mean?');

    const second = await tutorService.startTurn(c, user, lessonId, { content: '5 each', mode: 'explain_simply' });
    await collect(second.stream());
    const p2 = model.payloads[1]!;
    // Append-only history: the first request's messages are a prefix of the second's.
    expect(p2.messages.slice(0, p1.messages.length)).toEqual(p1.messages);
    expect(p2.messages.at(-2)!.content).toContain('Explain simply');

    const view = await tutorService.getConversation(c, user, lessonId);
    expect(view.messages.map((m) => [m.role, m.status])).toEqual([
      ['user', 'complete'],
      ['assistant', 'complete'],
      ['user', 'complete'],
      ['assistant', 'complete'],
    ]);
    expect(view.messages[0]).toMatchObject({ content: 'What is a mean?', quote: 'divide by how many', mode: 'socratic' });
    const row = await db.selectFrom('messages').select(['model', 'input_tokens', 'output_tokens']).where('id', '=', first.assistantMessageId).executeTakeFirstOrThrow();
    expect(row).toEqual({ model: 'claude-opus-5-5', input_tokens: 4200, output_tokens: 50 });
    const ledger = await db.selectFrom('ai_requests').select('feature').where('user_id', '=', user).execute();
    expect(ledger.map((r) => r.feature)).toEqual(['tutor_chat', 'tutor_chat']);
  });

  it('keeps what was said when the learner stops an answer, and leaves failed answers out of the history', async () => {
    const user = await newUser();
    const { lessonId } = await readyLesson(user);
    const model = scripted([{ text: 'The mean is the total divided by the count of values.', abortAfter: 2 }, new AiError('overloaded', 'busy', true), 'Fine.']);
    const c = ctx(model.factory);

    const stopped = await tutorService.startTurn(c, user, lessonId, { content: 'Explain', mode: 'step_by_step' });
    const events = await collect(stopped.stream());
    expect(events.at(-1)).toEqual({ type: 'done', status: 'stopped' });

    const failed = await tutorService.startTurn(c, user, lessonId, { content: 'Again', mode: 'step_by_step' });
    const failedEvents = await collect(failed.stream());
    expect(failedEvents.at(-1)).toEqual({ type: 'error', message: 'The tutor is busy right now. Please try again in a moment.' });

    await collect((await tutorService.startTurn(c, user, lessonId, { content: 'Third', mode: 'real_world' })).stream());
    const history = model.payloads[2]!.messages.filter((m) => m.role !== 'system').map((m) => [m.role, m.content]);
    expect(history).toEqual([
      ['user', 'Explain'],
      ['assistant', 'The mean is the total di\n\n[The learner stopped this answer here.]'],
      ['user', 'Third'],
    ]);
    const view = await tutorService.getConversation(c, user, lessonId);
    expect(view.messages.map((m) => m.status)).toEqual(['complete', 'stopped', 'complete', 'failed', 'complete', 'complete']);
  });

  it('refuses a second question while an answer is being written, and clears only when idle', async () => {
    const user = await newUser();
    const { lessonId } = await readyLesson(user);
    const c = ctx(scripted(['One.', 'Two.']).factory);
    const pending = await tutorService.startTurn(c, user, lessonId, { content: 'First', mode: 'socratic' });
    await expect(tutorService.startTurn(c, user, lessonId, { content: 'Second', mode: 'socratic' })).rejects.toMatchObject({ code: 'conflict' });
    await expect(tutorService.clearConversation(c, user, lessonId)).rejects.toMatchObject({ code: 'conflict' });
    await collect(pending.stream());

    const view = await tutorService.getConversation(c, user, lessonId);
    await tutorService.setFeedback(c, user, { messageId: view.messages[1]!.id, feedback: 1 });
    expect((await tutorService.getConversation(c, user, lessonId)).messages[1]!.feedback).toBe(1);
    await expect(tutorService.setFeedback(c, user, { messageId: view.messages[0]!.id, feedback: 1 })).rejects.toMatchObject({ code: 'not_found' });

    await tutorService.clearConversation(c, user, lessonId);
    expect((await tutorService.getConversation(c, user, lessonId)).messages).toEqual([]);
  });

  it('validates input, hides other learners’ lessons, and needs a written lesson and AI', async () => {
    const user = await newUser();
    const other = await newUser();
    const { lessonId } = await readyLesson(user);
    const c = ctx(scripted([]).factory);
    await expect(tutorService.startTurn(c, user, lessonId, { content: '   ', mode: 'socratic' })).rejects.toMatchObject({ code: 'validation' });
    await expect(tutorService.startTurn(c, user, lessonId, { content: 'Hi', mode: 'lecture' })).rejects.toMatchObject({ code: 'validation' });
    await expect(tutorService.startTurn(c, user, lessonId, { content: 'x'.repeat(2001), mode: 'socratic' })).rejects.toMatchObject({ code: 'validation' });
    await expect(tutorService.startTurn(c, other, lessonId, { content: 'Hi', mode: 'socratic' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(tutorService.getConversation(c, other, lessonId)).rejects.toBeInstanceOf(ServiceError);
    await expect(tutorService.startTurn(ctx(), user, lessonId, { content: 'Hi', mode: 'socratic' })).rejects.toMatchObject({ code: 'ai_unavailable' });

    const unwritten = await readyLesson(user, false);
    await expect(tutorService.startTurn(c, user, unwritten.lessonId, { content: 'Hi', mode: 'socratic' })).rejects.toMatchObject({ code: 'conflict' });
    // Nothing was stored for rejected questions.
    const stored = await db.selectFrom('messages').select('id').where('user_id', '=', user).execute();
    expect(stored).toEqual([]);
  });
});
