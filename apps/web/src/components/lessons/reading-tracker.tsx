'use client';
import { Button } from '@lumen/ui';
import { useEffect, useRef, useState } from 'react';

const BEAT_MS = 30_000;

/** Share of the article the reader has scrolled past (0 at the top, 1 when its end is in view). */
function articlePosition(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const total = rect.height - window.innerHeight;
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, -rect.top / total));
}

/**
 * Records reading time (only while the tab is visible) and the reader's position, so the lesson can
 * reopen where they stopped. Sends a beat every 30 s and a final one when the page is hidden.
 */
export function ReadingTracker({ lessonId, articleId, resumeAt }: { lessonId: string; articleId: string; resumeAt: number | null }) {
  const [showResume, setShowResume] = useState(resumeAt !== null);
  const visibleSince = useRef<number | null>(null);

  useEffect(() => {
    const article = document.getElementById(articleId);
    if (!article) return;
    // Until the reader scrolls, keep the saved position (so "Continue where you left off" still works).
    let moved = false;
    const onScroll = () => {
      moved = true;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    const send = (keepalive = false) => {
      const now = Date.now();
      const seconds = visibleSince.current === null ? 0 : Math.min(120, Math.round((now - visibleSince.current) / 1000));
      visibleSince.current = document.visibilityState === 'visible' ? now : null;
      void fetch(`/api/lessons/${lessonId}/activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seconds, position: moved ? Math.round(articlePosition(article) * 1000) / 1000 : null }),
        keepalive,
      }).catch(() => {});
    };
    if (document.visibilityState === 'visible') visibleSince.current = Date.now();
    // Records the open itself, so the lesson counts as started.
    send();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') send();
    }, BEAT_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') send(true);
      else visibleSince.current = Date.now();
    };
    const onPageHide = () => send(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('scroll', onScroll);
      send(true);
    };
  }, [lessonId, articleId]);

  if (!showResume || resumeAt === null) return null;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3 rounded-panel border border-line bg-surface px-4 py-3 text-sm">
      <span>You read part of this lesson before.</span>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          const article = document.getElementById(articleId);
          if (article) {
            const rect = article.getBoundingClientRect();
            const top = window.scrollY + rect.top + resumeAt * Math.max(0, rect.height - window.innerHeight);
            window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          }
          setShowResume(false);
        }}
      >
        Continue where you left off
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setShowResume(false)}>
        Start from the top
      </Button>
    </div>
  );
}
