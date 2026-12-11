'use client';
import { Button, Notice, Spinner } from '@lumen/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { cancelGenerationAction } from '@/actions/paths';
import type { GenerationStatus } from '@/lib/generation-types';

const STAGE_FALLBACK: Record<GenerationStatus['status'], string> = {
  queued: 'Waiting to start',
  running: 'Working on it',
  succeeded: 'Ready',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/**
 * Shows a path generation's live status by polling /api/generations/[id]. Polls quickly at first,
 * then more slowly; stops when the job finishes. On success, either opens the draft or refreshes
 * the surrounding page.
 */
export function GenerationProgress({
  jobId,
  initial,
  onSuccess = 'open',
  compact = false,
  label: progressLabel = 'Path preparation progress',
}: {
  jobId: string;
  initial: GenerationStatus;
  onSuccess?: 'open' | 'refresh';
  compact?: boolean;
  /** The progress bar's accessible name. */
  label?: string;
}) {
  const router = useRouter();
  const [polled, setStatus] = useState(initial);
  const [connectionLost, setConnectionLost] = useState(false);
  const [cancelState, cancelAction, cancelling] = useActionState(cancelGenerationAction, { status: 'idle' });
  // A successful cancel wins over whatever the last poll said.
  const status: GenerationStatus = cancelState.status === 'success' ? { ...polled, status: 'cancelled' } : polled;
  const done = status.status === 'succeeded' || status.status === 'failed' || status.status === 'cancelled';

  useEffect(() => {
    if (done) return;
    let stopped = false;
    let delay = 1500;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/generations/${jobId}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as GenerationStatus;
        if (stopped) return;
        failures = 0;
        setConnectionLost(false);
        setStatus(next);
        if (next.status === 'succeeded' || next.status === 'failed' || next.status === 'cancelled') return;
      } catch {
        failures++;
        if (failures >= 3) setConnectionLost(true);
      }
      delay = Math.min(10_000, delay * 1.25);
      if (!stopped) timer = setTimeout(poll, delay);
    };
    timer = setTimeout(poll, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [jobId, done]);

  useEffect(() => {
    if (status.status !== 'succeeded') return;
    if (onSuccess === 'open' && status.pathId) router.push(`/paths/${status.pathId}`);
    else router.refresh();
  }, [status.status, status.pathId, onSuccess, router]);

  if (status.status === 'failed') {
    return (
      <Notice tone="error" title="We couldn’t prepare this path">
        <p>{status.errorMessage ?? 'Something went wrong. Please try again.'}</p>
        <Link href="/paths/new" className="mt-2 inline-block font-medium text-ink underline underline-offset-4">
          Try again
        </Link>
      </Notice>
    );
  }
  if (status.status === 'cancelled') {
    return <Notice title="Request cancelled">Nothing was generated and nothing was charged to your AI allowance.</Notice>;
  }

  const percent = status.status === 'succeeded' ? 100 : Math.max(status.progress, status.status === 'running' ? 5 : 0);
  const label = status.stage ?? STAGE_FALLBACK[status.status];
  return (
    <div className={compact ? '' : 'rounded-panel border border-line bg-surface p-5 sm:p-6'}>
      <div className="flex items-center gap-3">
        {status.status === 'succeeded' ? null : <Spinner />}
        <p className="font-medium" aria-live="polite">
          {status.status === 'succeeded' ? 'Your draft is ready' : label}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={progressLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-sunken"
      >
        <div className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${percent}%` }} />
      </div>
      {!compact && status.status !== 'succeeded' && (
        <p className="mt-4 text-sm text-ink-muted">
          This usually takes one to three minutes. You can leave this page; the draft will be waiting in your paths.
        </p>
      )}
      {connectionLost && (
        <p className="mt-3 text-sm text-danger" role="status">
          Lost contact with the server. Still trying…
        </p>
      )}
      {status.status === 'queued' && (
        <form action={cancelAction} className="mt-4">
          <input type="hidden" name="jobId" value={jobId} />
          <Button type="submit" variant="ghost" size="sm" pending={cancelling}>
            Cancel request
          </Button>
          {cancelState.status === 'error' && <p className="mt-2 text-sm text-danger">{cancelState.message}</p>}
        </form>
      )}
    </div>
  );
}
