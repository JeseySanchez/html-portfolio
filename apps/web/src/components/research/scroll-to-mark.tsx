'use client';
import { useEffect } from 'react';

/** Scrolls the highlighted passage into view and focuses it, so keyboard and screen-reader users land there too. */
export function ScrollToMark({ id }: { id: string }) {
  useEffect(() => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
  }, [id]);
  return null;
}
