'use client';
import { Dialog as D } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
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
        {description ? (
          <D.Description className="mt-2 text-ink-muted">{description}</D.Description>
        ) : (
          <D.Description className="sr-only">{title}</D.Description>
        )}
        <div className="mt-5">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

/**
 * A side panel built on the dialog primitive: full screen on small screens, a right-hand column on
 * large ones. Non-modal by default, so the page beside it stays usable; Escape closes it and returns
 * focus to the trigger. Layout inside is up to the caller (use SheetTitle and SheetDescription).
 */
export const Sheet = ({ modal = false, ...props }: ComponentProps<typeof D.Root>) => (
  <D.Root modal={modal} {...props} />
);
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;
export const SheetTitle = D.Title;
export const SheetDescription = D.Description;
export function SheetContent({ className, ...props }: ComponentProps<typeof D.Content>) {
  return (
    <D.Portal>
      <D.Content
        // Keep the panel open while the learner works with the page beside it.
        onInteractOutside={(e) => e.preventDefault()}
        className={cn(
          'fixed inset-0 z-40 flex flex-col border-line bg-surface shadow-[0_24px_64px_-24px_rgb(0_0_0/0.35)] focus:outline-none data-[state=open]:animate-[lm-fade-in_160ms_ease-out] lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[27rem] lg:border-l',
          className,
        )}
        {...props}
      />
    </D.Portal>
  );
}
