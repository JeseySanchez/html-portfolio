import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <svg className={cn('size-5 animate-spin', className)} viewBox="0 0 24 24" fill="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('animate-pulse rounded-control bg-sunken', className)} {...props} />;
}

type Tone = 'info' | 'success' | 'error';
const toneClass: Record<Tone, string> = {
  info: 'border-line bg-surface text-ink',
  success: 'border-success/40 bg-success-soft text-ink',
  error: 'border-danger/40 bg-danger-soft text-ink',
};

/** Inline status message. Errors are announced assertively, everything else politely. */
export function Notice({ tone = 'info', title, children, className }: { tone?: Tone; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-panel border px-4 py-3 text-sm', toneClass[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn(title && 'mt-1', 'text-ink-muted')}>{children}</div>}
    </div>
  );
}

/** An empty screen is an invitation to act: say what goes here and offer the first step. */
export function EmptyState({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-panel border border-dashed border-line-strong px-6 py-10', className)}>
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <div className="mt-2 max-w-prose text-ink-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'This page couldn’t load', children, action }: { title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="rounded-panel border border-danger/40 bg-danger-soft px-6 py-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children && <div className="mt-2 max-w-prose text-ink-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'mark'; className?: string }) {
  const tones = { neutral: 'bg-sunken text-ink-muted', accent: 'bg-accent-soft text-accent', mark: 'bg-mark text-mark-ink' };
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', tones[tone], className)}>{children}</span>;
}

/** Highlighter mark. Reserve it for the one thing on a screen that matters most. */
export function Mark({ children, draw = false, className }: { children: ReactNode; draw?: boolean; className?: string }) {
  return (
    <mark className={cn('lm-mark bg-transparent', className)} data-draw={draw || undefined}>
      {children}
    </mark>
  );
}
