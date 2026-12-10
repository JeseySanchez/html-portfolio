'use client';
import { Button, Notice, Spinner } from '@lumen/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { startLessonAction } from '@/actions/lessons';
import type { ActionState } from '@/lib/action-state-types';
import type { LessonLive as LiveState } from '@/lib/lesson-types';
import { LiveMarkdown } from '@/lib/markdown/live-markdown';

const POLL_MS = 1200;

/**
 * The part of the lesson page that changes while a lesson is being written. On first open it asks
 * for the lesson, then polls /api/lessons/[id]/live, shows the text as it arrives, and refreshes the
 * page (which renders the finished lesson on the server) when it is ready.
 *
 * `mode="banner"` is used while a rewrite runs above the current version: it shows progress only.
 */
export function LessonLive({
  lessonId,
  initial,
  canGenerate,
  mode = 'full',
  readingAttrs,
}: {
  lessonId: string;
  initial: LiveState;
  canGenerate: boolean;
  mode?: 'full' | 'banner';
  readingAttrs?: Record<string, string>;
}) {
  const router = useRouter();
  const [live, setLive] = useState<LiveState>(initial);
  const [startError, setStartError] = useState<string | null>(null);
  const [connectionLost, setConnectionLost] = useState(false);
  const [starting, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState(false);
  const requested = useRef(false);

  const start = () => {
    setStartError(null);
    startTransition(async () => {
      const result: ActionState = await startLessonAction(lessonId);
      if (result.status === 'error') setStartError(result.message);
      else setLive({ state: 'queued', jobId: '' });
    });
  };

  // First open: ask for the lesson once, automatically.
  useEffect(() => {
    if (initial.state === 'none' && canGenerate && !requested.current) {
      requested.current = true;
      start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  const active = live.state === 'queued' || live.state === 'generating';
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/lessons/${lessonId}/live`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as LiveState;
        if (stopped) return;
        failures = 0;
        setConnectionLost(false);
        setLive(next);
        if (next.state === 'ready') {
          router.refresh();
          return;
        }
        if (next.state === 'failed') return;
      } catch {
        failures++;
        if (failures >= 3) setConnectionLost(true);
      }
      if (!stopped) timer = setTimeout(poll, failures ? Math.min(10_000, POLL_MS * 2 ** failures) : POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, lessonId, router]);

  if (startError) {
    return (
      <Notice tone="error" title="This lesson couldn’t be started" className="mt-8">
        <p>{startError}</p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={start} pending={starting}>
          Try again
        </Button>
      </Notice>
    );
  }

  if (live.state === 'failed') {
    if (dismissed) return null;
    return (
      <Notice tone="error" title={mode === 'banner' ? 'The rewrite didn’t work' : 'This lesson couldn’t be written'} className="mt-8">
        <p>{live.message}</p>
        {mode === 'full' && canGenerate && (
          <Button variant="secondary" size="sm" className="mt-3" onClick={start} pending={starting}>
            Try again
          </Button>
        )}
        {mode === 'banner' && (
          <>
            <p className="mt-2">The version below is unchanged.</p>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setDismissed(true)}>
              Dismiss
            </Button>
          </>
        )}
      </Notice>
    );
  }

  if (live.state === 'none') {
    if (!canGenerate) {
      return (
        <Notice className="mt-8" title="This lesson hasn’t been written yet">
          Lessons are written by AI the first time you open them, and AI isn’t set up on this server yet.
        </Notice>
      );
    }
    return <Status label="Preparing your lesson" percent={0} />;
  }

  if (live.state === 'ready') {
    return <Status label="Your lesson is ready" percent={100} />;
  }

  const percent = live.state === 'generating' ? live.progress : 0;
  const label = live.state === 'queued' ? (mode === 'banner' ? 'Waiting to start the rewrite' : 'Waiting to start writing') : mode === 'banner' ? 'Rewriting this lesson' : 'Writing your lesson';

  return (
    <>
      <Status label={label} percent={percent} detail={mode === 'banner' ? 'The new version replaces this one when it’s ready.' : 'You can start reading while it’s written.'} />
      {connectionLost && (
        <p className="mt-2 text-sm text-danger" role="status">
          Lost connection. Still trying…
        </p>
      )}
      {mode === 'full' && live.state === 'generating' && live.content && (
        <div className="lm-lesson mt-8" {...readingAttrs} aria-busy="true">
          <LiveMarkdown markdown={live.content} />
          <span className="lm-caret" aria-hidden />
        </div>
      )}
    </>
  );
}

function Status({ label, percent, detail }: { label: string; percent: number; detail?: string }) {
  return (
    <div className="mt-8 rounded-panel border border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-3">
        {percent < 100 && <Spinner />}
        <p className="font-medium" role="status" aria-live="polite">
          {label}
        </p>
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(percent, 3)}%` }} />
      </div>
      {detail && <p className="mt-2 text-sm text-ink-muted">{detail}</p>}
    </div>
  );
}
