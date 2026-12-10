'use client';
import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-ink/40 data-[state=open]:animate-[lm-fade-in_160ms_ease-out]" />
      <D.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-panel border border-line bg-surface p-6 shadow-[0_24px_64px_-24px_rgb(0_0_0/0.35)] focus:outline-none data-[state=open]:animate-[lm-dialog-in_200ms_cubic-bezier(0.25,1,0.5,1)]',
          className,
        )}
      >
        <D.Title className="text-xl font-semibold">{title}</D.Title>
        {description ? <D.Description className="mt-2 text-ink-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
        <div className="mt-5">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
