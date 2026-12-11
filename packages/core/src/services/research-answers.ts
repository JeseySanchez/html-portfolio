import { AiError, buildResearchRequest, researchPrompt, type AiObserver, type AiRequestRecord, type CitableResult, type ResearchHistoryTurn } from '@lumen/ai';
import { asSystem, asUser, research } from '@lumen/db';
import { z } from 'zod';
import { ANSWERS, RESEARCH_MODE_VALUES, assembleAnswer, citableBlocks, passageTitle, retrievalQuery, stripMarkers, type CheckedCitation, type ResearchModeOption, type SentPassage } from '../domain/research-answers';
import { assertAiAllowed, ledgerObserver } from './ai-usage';
import { ServiceError, validationError, type ServiceContext } from './context';
import { assertUuid } from './lessons';
import { retrievePassages } from './research';

/**
 * Questions answered from a notebook's sources (R3, D-036). Each question retrieves the best
 * passages (words and meaning), sends them as citable search results, and keeps only citations that
 * point at text that was actually sent.
 */

const NOT_FOUND = 'This notebook doesn’t exist or isn’t yours.';
const PARTIAL_WRITE_MS = 1500;
const HISTORY_LOAD = 24;

const questionSchema = z.object({
  content: z
    .string()
    .transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .pipe(z.string().min(2, 'Type a question.').max(ANSWERS.questionMaxChars, `Keep the question under ${ANSWERS.questionMaxChars.toLocaleString('en')} characters.`)),
  mode: z.enum(RESEARCH_MODE_VALUES).default('ask'),
});

const feedbackSchema = z.object({ messageId: z.uuid(), feedback: z.union([z.literal(1), z.literal(-1), z.null()]) });

export interface CitationView {
  ordinal: number;
  sourceId: string | null;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  at: number;
  len: number;
  quote: string;
}

export interface ResearchMessageView {
  id: string;
  role: 'user' | 'assistant';
  /** Markdown; assistant answers carry [[n]] citation markers. */
  content: string;
  mode: ResearchModeOption;
  status: 'streaming' | 'complete' | 'stopped' | 'failed';
  feedback: -1 | 1 | null;
  citations: CitationView[];
  /** Citations the model gave that failed validation and were removed. */
  dropped: number;
}

/** Events sent to the browser while an answer streams (one JSON object per line). */
export type ResearchStreamEvent =
  | { type: 'start'; userMessageId: string; assistantMessageId: string; passages: number }
  | { type: 'delta'; text: string }
  | { type: 'done'; status: 'complete' | 'stopped'; content: string; citations: CitationView[]; dropped: number }
  | { type: 'error'; message: string };

function storedCitationView(c: { ordinal: number; source_id: string | null; source_title: string; page_start: number | null; page_end: number | null; char_start: number; char_end: number; quote: string }): CitationView {
  return { ordinal: c.ordinal, sourceId: c.source_id, sourceTitle: c.source_title, pageStart: c.page_start, pageEnd: c.page_end, at: c.char_start, len: c.char_end - c.char_start, quote: c.quote };
}

function checkedCitationView(c: CheckedCitation): CitationView {
  return { ordinal: c.ordinal, sourceId: c.sourceId, sourceTitle: c.sourceTitle, pageStart: c.pageStart, pageEnd: c.pageEnd, at: c.charStart, len: c.charEnd - c.charStart, quote: c.quote };
}

function answersAvailable(ctx: ServiceContext) {
  if (!ctx.createTextModel) return false;
  // Adapters without cited streaming (test doubles of older shape) can't answer.
  return typeof ctx.createTextModel(() => {}).streamCited === 'function';
}

/** The notebook's conversation: messages with their citations, and whether questions can be asked. */
export async function getConversation(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  const staleBefore = ctx.now().getTime() - ANSWERS.staleReplySec * 1000;
  return asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOT_FOUND);
    const messages = await research.listResearchMessages(tx, notebookId, ANSWERS.conversationLimit);
    const citations = await research.citationsForMessages(tx, messages.filter((m) => m.role === 'assistant').map((m) => m.id));
    const ready = (await research.listSources(tx, userId, notebookId)).some((s) => s.status === 'ready');
    return {
      notebook: { id: notebook.id, title: notebook.title },
      available: answersAvailable(ctx),
      hasReadySources: ready,
      full: messages.length >= ANSWERS.conversationLimit,
      messages: messages.map(
        (m): ResearchMessageView => ({
          id: m.id,
          role: m.role,
          content: m.content,
          mode: m.mode,
          status: m.status === 'streaming' && m.created_at.getTime() < staleBefore ? 'failed' : m.status,
          feedback: m.feedback,
          citations: citations.filter((c) => c.message_id === m.id).map(storedCitationView),
          dropped: m.dropped_citations ?? 0,
        }),
      ),
    };
  });
}
export type ResearchConversationView = Awaited<ReturnType<typeof getConversation>>;

/** Complete question-and-answer pairs, as context for the next question (citation markers removed). */
function historyFrom(messages: { role: 'user' | 'assistant'; content: string; status: string; mode: ResearchModeOption }[]): ResearchHistoryTurn[] {
  const turns: ResearchHistoryTurn[] = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    const q = messages[i]!;
    const a = messages[i + 1]!;
    if (q.role !== 'user' || a.role !== 'assistant') continue;
    if ((a.status !== 'complete' && a.status !== 'stopped') || !a.content.trim()) continue;
    turns.push({ role: 'user', content: q.content, mode: q.mode }, { role: 'assistant', content: stripMarkers(a.content) });
    i++;
  }
  return turns;
}

/**
 * Validates the question, retrieves passages and stores the question, then returns the answer as a
 * stream of events. Setup errors (validation, limits, nothing retrieved) throw before streaming.
 */
export async function startTurn(ctx: ServiceContext, userId: string, notebookId: string, raw: unknown) {
  assertUuid(notebookId);
  const parsed = questionSchema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const input = parsed.data;

  const loaded = await asUser(ctx.db, userId, async (tx) => {
    const notebook = await research.getNotebook(tx, userId, notebookId);
    if (!notebook) throw new ServiceError('not_found', NOT_FOUND);
    const sources = await research.listSources(tx, userId, notebookId);
    if (!sources.some((s) => s.status === 'ready')) throw new ServiceError('conflict', 'Questions can be asked once a source has finished processing.');
    const stored = await research.listResearchMessages(tx, notebookId, HISTORY_LOAD);
    return { title: notebook.title, stored };
  });
  if (!answersAvailable(ctx)) throw new ServiceError('ai_unavailable', 'Answering questions isn’t available right now.');
  await assertAiAllowed(ctx, userId, 'research_answer', 'You’ve asked a lot of questions in the last hour. Take a short break, then ask again.');

  const previousQuestion = [...loaded.stored].reverse().find((m) => m.role === 'user')?.content ?? null;
  const retrieved = await retrievePassages(ctx, userId, notebookId, retrievalQuery(input.content, previousQuestion), { limit: ANSWERS.passages, anyWord: true });
  if (retrieved.fused.length === 0) {
    throw new ServiceError('conflict', 'Nothing in this notebook’s sources matches that question. Try other words, or add a source that covers it.');
  }
  // Passages in reading order within each source make cross-passage answers easier to follow.
  const rows = retrieved.fused.map((f) => retrieved.byId.get(f.id)!);
  const sent: SentPassage[] = rows.map((r) => ({
    chunkId: r.id,
    sourceId: r.source_id,
    sourceTitle: r.source_title,
    pageStart: r.page_start,
    pageEnd: r.page_end,
    charStart: r.char_start,
    blocks: citableBlocks(r.text),
  }));
  const results: CitableResult[] = rows.map((r, i) => ({
    source: `chunk:${r.id}`,
    title: passageTitle({ sourceTitle: r.source_title, pageStart: r.page_start, pageEnd: r.page_end, headingPath: r.heading_path }),
    blocks: sent[i]!.blocks.map((b) => b.text),
  }));

  const ids = await asSystem(ctx.db, async (tx) => {
    await research.lockNotebook(tx, notebookId);
    await research.failStaleResearchReplies(tx, notebookId, ANSWERS.staleReplySec);
    if (await research.activeResearchReply(tx, notebookId, ANSWERS.staleReplySec)) throw new ServiceError('conflict', 'An answer is still being written. Wait for it to finish.');
    if ((await research.countResearchMessages(tx, notebookId)) + 2 > ANSWERS.conversationLimit) {
      throw new ServiceError('conflict', 'This conversation is full. Clear it to start a new one.');
    }
    return research.startResearchTurn(tx, {
      notebookId,
      userId,
      content: input.content,
      mode: input.mode,
      promptId: researchPrompt.id,
      promptVersion: researchPrompt.version,
      passageCount: results.length,
    });
  });

  const request = buildResearchRequest({ notebookTitle: loaded.title, mode: input.mode, question: input.content, history: historyFrom(loaded.stored) });

  async function* stream(signal?: AbortSignal): AsyncGenerator<ResearchStreamEvent> {
    yield { type: 'start', userMessageId: ids.userMessageId, assistantMessageId: ids.assistantMessageId, passages: results.length };
    const messageId = ids.assistantMessageId;
    let record: AiRequestRecord | null = null;
    const ledger = ledgerObserver(ctx, userId);
    const observer: AiObserver = async (r) => {
      record = r;
      await ledger(r);
    };
    const finish = (content: string, status: 'complete' | 'stopped' | 'failed', citations: CheckedCitation[], dropped: number | null) => {
      const r = record as AiRequestRecord | null;
      return asSystem(ctx.db, (tx) =>
        research.finishResearchReply(tx, messageId, userId, {
          content,
          status,
          model: r?.model ?? null,
          inputTokens: r ? r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens : null,
          outputTokens: r?.usage.outputTokens ?? null,
          droppedCitations: dropped,
          citations,
        }),
      );
    };

    let text = '';
    let lastWrite = Date.now();
    try {
      const model = ctx.createTextModel?.(observer);
      if (!model?.streamCited) throw new AiError('not_configured', 'AI not configured');
      for await (const event of model.streamCited({
        feature: researchPrompt.feature,
        promptId: researchPrompt.id,
        promptVersion: researchPrompt.version,
        system: request.system,
        history: request.history,
        results,
        question: request.question,
        signal,
      })) {
        if (event.type === 'text') {
          text += event.text;
          yield { type: 'delta', text: event.text };
          if (Date.now() - lastWrite >= PARTIAL_WRITE_MS) {
            lastWrite = Date.now();
            await asSystem(ctx.db, (tx) => research.writePartialResearchReply(tx, messageId, text));
          }
        } else {
          const answer = assembleAnswer(event.blocks, sent);
          await finish(answer.content, 'complete', answer.citations, answer.dropped);
          yield { type: 'done', status: 'complete', content: answer.content, citations: answer.citations.map(checkedCitationView), dropped: answer.dropped };
          return;
        }
      }
      // The stream ended without a final message: keep what was written, without citations.
      await finish(text, 'stopped', [], null);
      yield { type: 'done', status: 'stopped', content: text, citations: [], dropped: 0 };
    } catch (error) {
      if (error instanceof AiError && error.code === 'aborted') {
        // Citations arrive with the finished answer, so a stopped answer has none.
        await finish(text, 'stopped', [], null);
        yield { type: 'done', status: 'stopped', content: text, citations: [], dropped: 0 };
        return;
      }
      if (!(error instanceof AiError)) console.error('[research] answer failed', error);
      await finish(text, 'failed', [], null).catch((e) => console.error('[research] could not record failure', e));
      yield { type: 'error', message: failureMessage(error) };
    }
  }

  return { ...ids, stream };
}

export function failureMessage(error: unknown): string {
  if (error instanceof AiError) {
    if (error.code === 'refused') return 'This question can’t be answered here. Try asking it differently.';
    if (error.code === 'truncated') return 'The answer was too long and was cut off. Ask about a narrower part of the topic.';
    if (error.code === 'not_configured') return 'Answering questions isn’t available right now.';
    if (error.retryable) return 'The AI service is busy right now. Try again in a moment.';
  }
  return 'The question couldn’t be answered just now. Try again.';
}

/** Thumbs up or down on an answer (or clears the rating). */
export async function setFeedback(ctx: ServiceContext, userId: string, raw: unknown) {
  const parsed = feedbackSchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('validation', 'That rating couldn’t be saved.');
  const ok = await asUser(ctx.db, userId, (tx) => research.setResearchFeedback(tx, parsed.data.messageId, parsed.data.feedback));
  if (!ok) throw new ServiceError('not_found', 'That answer couldn’t be found.');
}

/** Deletes the notebook's conversation. Refused while an answer is still being written. */
export async function clearConversation(ctx: ServiceContext, userId: string, notebookId: string) {
  assertUuid(notebookId);
  await asUser(ctx.db, userId, async (tx) => {
    if (!(await research.getNotebook(tx, userId, notebookId))) throw new ServiceError('not_found', NOT_FOUND);
    if (await research.activeResearchReply(tx, notebookId, ANSWERS.staleReplySec)) {
      throw new ServiceError('conflict', 'Wait for the answer to finish, then clear the conversation.');
    }
    await research.clearResearchConversation(tx, notebookId);
  });
}
