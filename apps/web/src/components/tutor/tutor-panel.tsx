'use client';
import { TUTOR_MESSAGE_MAX, TUTOR_MODE_OPTIONS, type TutorModeOption } from '@lumen/core/domain';
import {
  Button,
  cn,
  Notice,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
  Spinner,
} from '@lumen/ui';
import {
  MessageCircleQuestion,
  Quote,
  RotateCcw,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ChatMarkdown } from '@/lib/markdown/chat-markdown';
import type { TutorEvent, TutorMessage, TutorView } from '@/lib/tutor-types';

type Load =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; view: TutorView };

const MODE_LABEL = Object.fromEntries(TUTOR_MODE_OPTIONS.map((m) => [m.value, m.label])) as Record<
  TutorModeOption,
  string
>;

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; fieldErrors?: Record<string, string[]> };
    const field = body.fieldErrors ? Object.values(body.fieldErrors)[0]?.[0] : undefined;
    return field ?? body.message ?? 'Something went wrong. Please try again.';
  } catch {
    return res.status === 401
      ? 'Your session has ended. Sign in again to keep going.'
      : 'Something went wrong. Please try again.';
  }
}

/** Reads NDJSON events from a streaming response. */
async function* readEvents(res: Response): AsyncGenerator<TutorEvent> {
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
      if (line) yield JSON.parse(line) as TutorEvent;
    }
  }
}

/** Text the learner has selected inside the lesson, if any. */
function lessonSelection(articleId: string): string | null {
  const selection = typeof window === 'undefined' ? null : window.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const article = document.getElementById(articleId);
  const node = selection.anchorNode;
  if (!article || !node || !article.contains(node)) return null;
  const text = selection.toString().replace(/\s+/g, ' ').trim();
  return text.length >= 3 ? text.slice(0, 1200) : null;
}

/**
 * The lesson tutor: a side panel (full screen on small screens) beside the lesson. It is not modal on
 * large screens, so the learner can keep reading and select text to ask about while it is open.
 * Answers stream from /api/tutor/[lessonId]/messages; the model is only ever called by the server.
 */
export function TutorPanel({
  lessonId,
  lessonTitle,
  articleId,
}: {
  lessonId: string;
  lessonTitle: string;
  articleId: string;
}) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [mode, setMode] = useState<TutorModeOption>('explain_simply');
  const [draft, setDraft] = useState('');
  const [quote, setQuote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const fetchConversation = useCallback(async () => {
    setLoad({ state: 'loading' });
    try {
      const res = await fetch(`/api/tutor/${lessonId}`, { cache: 'no-store' });
      if (!res.ok) return setLoad({ state: 'error', message: await errorMessage(res) });
      const view = (await res.json()) as TutorView;
      setMessages(view.messages);
      setLoad({ state: 'ready', view });
    } catch {
      setLoad({
        state: 'error',
        message: 'The tutor could not be reached. Check your connection and try again.',
      });
    }
  }, [lessonId]);

  const openPanel = () => {
    setQuote(lessonSelection(articleId));
    setOpen(true);
    if (load.state !== 'ready') void fetchConversation();
  };

  // While open, selecting text in the lesson attaches it to the next question.
  useEffect(() => {
    if (!open) return;
    const onSelect = () => {
      const text = lessonSelection(articleId);
      if (text) setQuote(text);
    };
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, [open, articleId]);

  // On large screens the page makes room for the panel instead of sitting underneath it.
  useEffect(() => {
    if (!open) return;
    document.documentElement.dataset.sidePanel = 'open';
    return () => {
      delete document.documentElement.dataset.sidePanel;
    };
  }, [open]);

  // Keep the newest text in view unless the learner scrolled up to read.
  useEffect(() => {
    const log = logRef.current;
    if (log && stickToBottom.current) log.scrollTop = log.scrollHeight;
  }, [messages]);

  // Stop a running answer if the page is left.
  useEffect(() => () => abortRef.current?.abort(), []);

  const patch = (
    id: string,
    change: Partial<TutorMessage> | ((m: TutorMessage) => Partial<TutorMessage>),
  ) =>
    setMessages((list) =>
      list.map((m) =>
        m.id === id ? { ...m, ...(typeof change === 'function' ? change(m) : change) } : m,
      ),
    );

  async function ask(content: string) {
    const text = content.trim();
    if (!text || sending) return;
    setNotice(null);
    setSending(true);
    stickToBottom.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    let assistantId: string | null = null;
    try {
      const res = await fetch(`/api/tutor/${lessonId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text, mode, quote }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        setNotice(await errorMessage(res));
        return;
      }
      setDraft('');
      setQuote(null);
      for await (const event of readEvents(res)) {
        if (event.type === 'start') {
          assistantId = event.assistantMessageId;
          setMessages((list) => [
            ...list,
            {
              id: event.userMessageId,
              role: 'user',
              content: text,
              mode,
              quote,
              status: 'complete',
              feedback: null,
            },
            {
              id: event.assistantMessageId,
              role: 'assistant',
              content: '',
              mode,
              quote: null,
              status: 'streaming',
              feedback: null,
            },
          ]);
        } else if (event.type === 'delta' && assistantId) {
          const delta = event.text;
          patch(assistantId, (m) => ({ content: m.content + delta }));
        } else if (event.type === 'done' && assistantId) {
          patch(assistantId, { status: event.status });
        } else if (event.type === 'error' && assistantId) {
          patch(assistantId, { status: 'failed' });
          setNotice(event.message);
        }
      }
    } catch (error) {
      if (assistantId) {
        // The server keeps what was written; mark it stopped here (or failed if the connection dropped).
        const stopped = controller.signal.aborted;
        patch(assistantId, (m) => ({
          status: stopped ? 'stopped' : m.status === 'streaming' ? 'failed' : m.status,
        }));
        if (!stopped) setNotice('The connection was lost while the tutor was answering.');
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setNotice('The tutor could not be reached. Check your connection and try again.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      inputRef.current?.focus();
    }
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

  async function rate(message: TutorMessage, value: 1 | -1) {
    const next = message.feedback === value ? null : value;
    patch(message.id, { feedback: next });
    const res = await fetch('/api/tutor/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: message.id, feedback: next }),
    }).catch(() => null);
    if (!res?.ok) {
      patch(message.id, { feedback: message.feedback });
      setNotice('Your rating could not be saved.');
    }
  }

  async function clear() {
    setConfirmClear(false);
    const res = await fetch(`/api/tutor/${lessonId}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok)
      return setNotice(res ? await errorMessage(res) : 'The conversation could not be cleared.');
    setMessages([]);
    setNotice(null);
    if (load.state === 'ready')
      setLoad({ state: 'ready', view: { ...load.view, messages: [], full: false } });
  }

  const view = load.state === 'ready' ? load.view : null;
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const lastFailed = messages.at(-1)?.role === 'assistant' && messages.at(-1)?.status === 'failed';
  const full = (view?.full ?? false) || messages.length >= 200;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          onPointerDown={() => setQuote(lessonSelection(articleId))}
          onClick={openPanel}
        >
          <MessageCircleQuestion aria-hidden className="size-4" /> Ask the tutor
        </Button>
      </SheetTrigger>
      <SheetContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-lg font-semibold">Tutor</SheetTitle>
            <SheetDescription className="truncate text-sm text-ink-muted">
              About: {lessonTitle}
            </SheetDescription>
          </div>
          {messages.length > 0 && !sending && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmClear(true)}
              aria-label="Clear conversation"
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
          )}
          <SheetClose asChild>
            <Button variant="ghost" size="sm" aria-label="Close tutor">
              <X aria-hidden className="size-4" />
            </Button>
          </SheetClose>
        </header>

        {confirmClear && (
          <div
            role="alertdialog"
            aria-label="Clear conversation"
            className="flex flex-wrap items-center gap-3 border-b border-line bg-sunken px-5 py-3 text-sm"
          >
            <p className="flex-1">Delete this conversation? This can’t be undone.</p>
            <Button size="sm" variant="secondary" onClick={() => setConfirmClear(false)}>
              Keep it
            </Button>
            <Button size="sm" variant="danger" onClick={() => void clear()}>
              Delete
            </Button>
          </div>
        )}

        <div
          ref={logRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}
          className="flex-1 overflow-y-auto px-5 py-5"
          role="log"
          aria-live="polite"
          aria-busy={sending}
          aria-label="Conversation"
        >
          {load.state === 'loading' && (
            <p className="flex items-center gap-2 text-sm text-ink-muted">
              <Spinner /> Loading the conversation…
            </p>
          )}
          {load.state === 'error' && (
            <Notice tone="error" title="The conversation didn’t load">
              {load.message}{' '}
              <button
                type="button"
                className="underline underline-offset-4"
                onClick={() => void fetchConversation()}
              >
                Try again
              </button>
            </Notice>
          )}
          {view && messages.length === 0 && (
            <div>
              <p className="text-ink-muted">
                Ask anything about this lesson. The tutor knows what the lesson covers and how you
                like things explained.
              </p>
              {view.available && (
                <ul className="mt-4 space-y-2" aria-label="Suggested questions">
                  {view.suggestions.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => void ask(s)}
                        disabled={sending}
                        className="w-full rounded-control border border-line px-3 py-2 text-left text-sm hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <ol className="space-y-5">
            {messages.map((m) => (
              <li key={m.id} className={cn(m.role === 'user' ? 'ml-8' : 'mr-2')}>
                {m.role === 'user' ? (
                  <div className="rounded-panel bg-sunken px-4 py-3">
                    <p className="sr-only">You asked ({MODE_LABEL[m.mode]}):</p>
                    {m.quote && (
                      <blockquote className="mb-2 line-clamp-3 border-l-2 border-mark pl-2 text-sm text-ink-muted">
                        {m.quote}
                      </blockquote>
                    )}
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    <p className="mt-1 text-xs text-ink-muted" aria-hidden>
                      {MODE_LABEL[m.mode]}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="sr-only">Tutor:</p>
                    {m.content ? (
                      <div className="lm-lesson lm-chat" data-font="sans">
                        <ChatMarkdown markdown={m.content} streaming={m.status === 'streaming'} />
                        {m.status === 'streaming' && <span className="lm-caret" aria-hidden />}
                      </div>
                    ) : m.status === 'streaming' ? (
                      <p className="flex items-center gap-2 text-sm text-ink-muted">
                        <Spinner /> Thinking…
                      </p>
                    ) : null}
                    {m.status === 'stopped' && (
                      <p className="mt-1 text-xs text-ink-muted">You stopped this answer.</p>
                    )}
                    {m.status === 'failed' && (
                      <p className="mt-1 text-xs text-danger">This answer didn’t finish.</p>
                    )}
                    {(m.status === 'complete' || m.status === 'stopped') && m.content && (
                      <div className="mt-2 flex gap-1">
                        <button
                          type="button"
                          aria-pressed={m.feedback === 1}
                          aria-label="Helpful"
                          onClick={() => void rate(m, 1)}
                          className={cn(
                            'rounded-control p-1.5 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
                            m.feedback === 1 && 'text-accent',
                          )}
                        >
                          <ThumbsUp aria-hidden className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-pressed={m.feedback === -1}
                          aria-label="Not helpful"
                          onClick={() => void rate(m, -1)}
                          className={cn(
                            'rounded-control p-1.5 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
                            m.feedback === -1 && 'text-danger',
                          )}
                        >
                          <ThumbsDown aria-hidden className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="border-t border-line px-5 py-4">
          {notice && (
            <Notice tone="error" className="mb-3">
              {notice}
              {lastFailed && lastUser && !sending && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 underline underline-offset-4"
                    onClick={() => void ask(lastUser.content)}
                  >
                    <RotateCcw aria-hidden className="size-3.5" /> Ask again
                  </button>
                </>
              )}
            </Notice>
          )}
          {view && !view.available ? (
            <p className="text-sm text-ink-muted">
              The tutor isn’t available right now. Your earlier conversation is still here.
            </p>
          ) : full ? (
            <p className="text-sm text-ink-muted">
              This conversation is full. Clear it to start a new one.
            </p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3">
              <fieldset className="flex flex-wrap gap-1.5">
                <legend className="sr-only">How should the tutor answer?</legend>
                {TUTOR_MODE_OPTIONS.map((o) => (
                  <label
                    key={o.value}
                    title={o.hint}
                    className="cursor-pointer rounded-full border border-line px-3 py-1 text-xs has-[:checked]:border-accent has-[:checked]:bg-accent has-[:checked]:text-accent-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
                  >
                    <input
                      type="radio"
                      name="tutor-mode"
                      value={o.value}
                      checked={mode === o.value}
                      onChange={() => setMode(o.value)}
                      className="sr-only"
                    />
                    {o.label}
                  </label>
                ))}
              </fieldset>
              {quote && (
                <div className="flex items-start gap-2 rounded-control border border-line px-3 py-2 text-sm">
                  <Quote aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-muted" />
                  <p className="line-clamp-2 flex-1 text-ink-muted">
                    <span className="sr-only">Asking about the selected text: </span>
                    {quote}
                  </p>
                  <button
                    type="button"
                    aria-label="Don’t include the selected text"
                    onClick={() => setQuote(null)}
                    className="text-ink-muted hover:text-ink"
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <label htmlFor="tutor-input" className="sr-only">
                  Your question
                </label>
                <textarea
                  id="tutor-input"
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={onKeyDown}
                  maxLength={TUTOR_MESSAGE_MAX}
                  rows={2}
                  placeholder={
                    quote ? 'What would you like to know about this?' : 'Ask a question…'
                  }
                  className="max-h-40 min-h-[2.75rem] flex-1 resize-y rounded-control border border-line bg-surface px-3 py-2 text-base focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                />
                {sending ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop the answer"
                  >
                    <Square aria-hidden className="size-4" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    disabled={!draft.trim() || load.state !== 'ready'}
                    aria-label="Send"
                  >
                    <Send aria-hidden className="size-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-ink-muted">
                Enter to send, Shift+Enter for a new line. The tutor can make mistakes.
              </p>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
