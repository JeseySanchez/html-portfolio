import type { ReactNode } from 'react';
import { AppNav } from '@/components/shell/app-nav';
import { Wordmark } from '@/components/shell/wordmark';
import { requireOnboardedUser } from '@/server/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { profile, user } = await requireOnboardedUser();
  const name = profile.display_name ?? user.email ?? 'Account';

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-2">
        Skip to content
      </a>

      <aside className="hidden border-r border-line md:flex md:flex-col md:px-4 md:py-6">
        <div className="px-3">
          <Wordmark href="/home" />
        </div>
        <nav aria-label="Main" className="mt-10">
          <AppNav orientation="vertical" />
        </nav>
        <div className="mt-auto border-t border-line px-3 pt-4">
          <p className="truncate text-sm font-medium" title={name}>
            {name}
          </p>
          <form action="/auth/sign-out" method="post">
            <button type="submit" className="mt-1 text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 px-4 backdrop-blur md:hidden">
        <div className="flex items-center justify-between py-3">
          <Wordmark href="/home" />
          <form action="/auth/sign-out" method="post">
            <button type="submit" className="text-sm text-ink-muted hover:text-ink">
              Sign out
            </button>
          </form>
        </div>
        <nav aria-label="Main" className="-mx-1 overflow-x-auto pb-2">
          <AppNav orientation="horizontal" />
        </nav>
      </header>

      <main id="main" tabIndex={-1} className="px-5 pb-24 pt-8 focus:outline-none sm:px-10 md:pt-14 lg:px-16">
        <div className="mx-auto max-w-4xl">{children}</div>
      </main>
    </div>
  );
}
