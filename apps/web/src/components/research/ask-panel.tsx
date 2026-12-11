'use client';
import { ANSWERS, RESEARCH_MODE_OPTIONS, type ResearchModeOption } from '@lumen/core/domain';
import { Button, cn, Dialog, DialogClose, DialogContent, EmptyState, Notice, Spinner } from '@lumen/ui';
import { Send, Square, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CitedMarkdown, citationPlace, passageHref } from '@/lib/markdown/cited-markdown';
import type { CitationView, ResearchConversationView, ResearchMessageView, ResearchStreamEvent } from '@/lib/research-types';

const MODE_LABEL = Object.fromEntries(RESEARCH_MODE_OPTIONS.map((m) => [m.value, m.label])) as Record<ResearchModeOption, string>;

async function errorMessage(res: Response): Promise<string> {
  if (res.status === 401) return 'Your session has ended. Sign in again to keep going.';
  try {
    const body = (await res.json()) as { message?: string; fieldErrors?: Record<string, string[]> };
    const field = body.fieldErrors ? Object.values(body.fieldErrors)[0]?.[0] : undefined;
    return field ?? body.message ?? 'Something went wrong. Try again.';
  } catch {
    return 'Something went wrong. Try again.';
  }
}

async function* readEvents(res: Response): AsyncGenerator<ResearchStreamEvent> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield JSON.parse(line) as ResearchStreamEvent;
    }
  }
}

function SourcesList({ citations, messageId }: { citations: CitationView[]; messageId: string }) {
  if (citations.length === 0) return null;
  return (
    <section aria-labelledby={`sources-${messageId}`} className="mt-4 border-t border-line pt-3">
      <h3 id={`sources-${messageId}`} className="text-sm font-semibold">
        Sources
      </h3>
      <ol className="mt-2 space-y-3">
        {citations.map((c) => {
          const place = citationPlace(c);
          const href = passageHref(c);
          return (
            <li key={c.ordinal} className="flex gap-3 text-sm">
              <span aria-hidden className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[0.7rem] font-semibold text-accent">
                {c.ordinal}
              </span>
              <div className="min-w-0">
                <p>
                  <span className="sr-only">Source {c.ordinal}: </span>
                  <span className="font-medium">{c.sourceTitle}</span>
                  {place && <span className="text-ink-muted">, {place}</span>}
                </p>
                <blockquote className="mt-1 line-clamp-3 border-l-2 border-line pl-2 text-ink-muted">{c.quote}</blockquote>
                {href ? (
                  <Link href={href} className="mt-1 inline-block font-medium text-accent underline-offset-4 hover:underline">
                    Open at this passage
                  </Link>
                ) : (
                  <p className="mt-1 text-ink-muted">This source was removed from the notebook.</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Answer({ m, onRate }: { m: ResearchMessageView; onRate?: (m: ResearchMessageView, value: 1 | -1) => void }) {
  const streaming = m.status === 'streaming';
  return (
    <article aria-label="Answer" aria-busy={streaming} className="rounded-panel border border-line bg-surface px-5 py-4">
      {m.content ? (
        <div className="lm-lesson lm-chat">
          <CitedMarkdown markdown={m.content} citations={m.citations} streaming={streaming} />
          {streaming && <span className="lm-caret" aria-hidden />}
        </div>
      ) : streaming ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner className="size-3.5" /> Reading your sources
        </p>
      ) : null}
      {streaming && m.content && <p className="mt-2 text-xs text-ink-muted">Citations appear when the answer is finished.</p>}
      {m.status === 'stopped' && <p className="mt-2 text-sm text-ink-muted">Stopped. Answers that are stopped early have no citations.</p>}
      {m.status === 'failed' && <p className="mt-2 text-sm text-danger">This answer didn’t finish.</p>}
      <SourcesList citations={m.citations} messageId={m.id} />
      {m.dropped > 0 && (
        <p className="mt-3 text-xs text-ink-muted">
          {m.dropped === 1 ? '1 citation was' : `${m.dropped} citations were`} removed because {m.dropped === 1 ? 'it' : 'they'} didn’t match the text of your sources. Claims marked ? aren’t confirmed.
        </p>
      )}
      {onRate && (m.status === 'complete' || m.status === 'stopped') && (
        <div className="mt-3 flex items-center gap-1">
          <span className="mr-1 text-xs text-ink-muted">Was this helpful?</span>
          <Button variant="ghost" size="sm" aria-pressed={m.feedback === 1} aria-label="Helpful" onClick={() => onRate(m, 1)}>
            <ThumbsUp aria-hidden className={cn('size-4', m.feedback === 1 && 'fill-current')} />
          </Button>
          <Button variant="ghost" size="sm" aria-pressed={m.feedback === -1} aria-label="Not helpful" onClick={() => onRate(m, -1)}>
            <ThumbsDown aria-hidden className={cn('size-4', m.feedback === -1 && 'fill-current')} />
          </Button>
        </div>
      )}
    </article>
  );
}

/**
 * Questions about a notebook's sources. Answers stream from /api/notebooks/[id]/questions; each
 * finished answer shows numbered citations that open the source at the cited sentences.
 */
export function AskPanel({ notebookId, initial }: { notebookId: string; initial: ResearchConversationView }) {
  const [messages, setMessages] = useState<ResearchMessageView[]>(initial.messages);
  const [mode, setMode] = useState<ResearchModeOption>('ask');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patch = (id: string, change: Partial<ResearchMessageView> | ((m: ResearchMessageView) => Partial<ResearchMessageView>)) =>
    setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...(typeof change === 'function' ? change(m) : change) } : m)));

  const full = initial.full || messages.length + 2 > ANSWERS.conversationLimit;
  const blocked = !initial.available
    ? 'Answering questions isn’t available right now.'
    : !initial.hasReadySources
      ? 'Questions can be asked once a source has finished processing.'
      : full
        ? 'This conversation is full. Clear it to start a new one.'
        : null;

  async function ask(content: string) {
    const text = content.trim();
    if (!text || sending || blocked) return;
    setNotice(null);
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let assistantId: string | null = null;
    try {
      const res = await fetch(`/api/notebooks/${notebookId}/questions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text, mode }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        setNotice(await errorMessage(res));
        return;
      }
      setDraft('');
      for await (const event of readEvents(res)) {
        if (event.type === 'start') {
          assistantId = event.assistantMessageId;
          const base = { mode, feedback: null, citations: [] as CitationView[], dropped: 0 };
          setMessages((list) => [
            ...list,
            { ...base, id: event.userMessageId, role: 'user', content: text, status: 'complete' },
            { ...base, id: event.assistantMessageId, role: 'assistant', content: '', status: 'streaming' },
          ]);
          requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
        } else if (event.type === 'delta' && assistantId) {
          const delta = event.text;
          patch(assistantId, (m) => ({ content: m.content + delta }));
        } else if (event.type === 'done' && assistantId) {
          patch(assistantId, { status: event.status, content: event.content, citations: event.citations, dropped: event.dropped });
        } else if (event.type === 'error' && assistantId) {
          patch(assistantId, { status: 'failed' });
          setNotice(event.message);
        }
      }
    } catch (error) {
      if (assistantId) {
        const stopped = controller.signal.aborted;
        patch(assistantId, (m) => ({ status: stopped ? 'stopped' : m.status === 'streaming' ? 'failed' : m.status }));
        if (!stopped) setNotice('The connection was lost while the answer was being written.');
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setNotice('Lumen couldn’t be reached. Check your connection and try again.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      inputRef.current?.focus();
    }
  }

  async function rate(message: ResearchMessageView, value: 1 | -1) {
    const next = message.feedback === value ? null : value;
    patch(message.id, { feedback: next });
    const res = await fetch('/api/research/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: message.id, feedback: next }),
    }).catch(() => null);
    if (!res?.ok) {
      patch(message.id, { feedback: message.feedback });
      setNotice('Your rating couldn’t be saved.');
    }
  }

  async function clear() {
    setConfirmClear(false);
    const res = await fetch(`/api/notebooks/${notebookId}/conversation`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) return setNotice(res ? await errorMessage(res) : 'The conversation couldn’t be cleared.');
    setMessages([]);
    setNotice(null);
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void ask(draft);
    }
  };
  const option = RESEARCH_MODE_OPTIONS.find((o) => o.value === mode)!;

  return (
    <div className="max-w-3xl space-y-6">
      <h2 className="sr-only">Conversation</h2>
      {messages.length === 0 ? (
        <EmptyState title="Ask about your sources">
          Answers come only from the passages in this notebook, with numbered citations you can open. When the sources don’t cover something, the answer says so.
        </EmptyState>
      ) : (
        <ol aria-label="Conversation" className="space-y-5">
          {messages.map((m) =>
            m.role === 'user' ? (
              <li key={m.id} className="ml-auto max-w-[85%] rounded-panel bg-sunken px-4 py-3">
                <p className="text-xs font-medium text-ink-muted">{MODE_LABEL[m.mode]}</p>
                <p className="mt-1 whitespace-pre-wrap">{m.content}</p>
              </li>
            ) : (
              <li key={m.id}>
                <Answer m={m} onRate={rate} />
              </li>
            ),
          )}
        </ol>
      )}
      <div ref={endRef} />

      {notice && <Notice tone="error">{notice}</Notice>}

      <form onSubmit={onSubmit} className="space-y-3 rounded-panel border border-line bg-surface p-4" aria-label="Ask your sources">
        <fieldset disabled={Boolean(blocked) || sending}>
          <legend className="text-sm font-medium">What do you want to do?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {RESEARCH_MODE_OPTIONS.map((o) => (
              <label
                key={o.value}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                  mode === o.value ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-muted hover:text-ink',
                )}
              >
                <input type="radio" name="mode" value={o.value} checked={mode === o.value} onChange={() => setMode(o.value)} className="sr-only" />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="research-question" className="sr-only">
          Your question
        </label>
        <textarea
          id="research-question"
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          maxLength={ANSWERS.questionMaxChars}
          placeholder={option.placeholder}
          disabled={Boolean(blocked)}
          aria-describedby={blocked ? 'ask-blocked' : 'ask-hint'}
          className="w-full resize-y rounded-control border border-line bg-paper px-3 py-2 text-[0.975rem] placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {blocked ? (
            <p id="ask-blocked" className="text-sm text-ink-muted">
              {blocked}
            </p>
          ) : (
            <p id="ask-hint" className="text-xs text-ink-muted">
              Enter to send, Shift+Enter for a new line. Each answer counts towards your monthly AI usage.
            </p>
          )}
          <div className="flex gap-2">
            {messages.length > 0 && !sending && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
                <Trash2 aria-hidden className="size-4" /> Clear conversation
              </Button>
            )}
            {sending ? (
              <Button type="button" variant="secondary" onClick={() => abortRef.current?.abort()}>
                <Square aria-hidden className="size-4" /> Stop
              </Button>
            ) : (
              <Button type="submit" disabled={Boolean(blocked) || !draft.trim()}>
                <Send aria-hidden className="size-4" /> Ask
              </Button>
            )}
          </div>
        </div>
      </form>

      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent title="Clear this conversation?" description="All questions and answers in this notebook are deleted. Your sources stay.">
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep it</Button>
            </DialogClose>
            <Button variant="danger" onClick={() => void clear()}>
              Clear conversation
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
