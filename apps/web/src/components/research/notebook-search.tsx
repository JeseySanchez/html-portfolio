'use client';
import { Button, Input } from '@lumen/ui';
import { Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTransition, type FormEvent } from 'react';

/**
 * The notebook's search box. A plain GET form, so it works before scripts load; with scripts it
 * navigates in place and shows the search is running.
 */
export function NotebookSearchForm({ query, disabled }: { query: string; disabled?: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
    startTransition(() => router.push(q ? `${pathname}?q=${encodeURIComponent(q)}` : pathname, { scroll: false }));
  }

  return (
    <form role="search" action={pathname} method="get" onSubmit={onSubmit} className="max-w-2xl">
      <label htmlFor="notebook-search" className="text-sm font-medium">
        Search this notebook
      </label>
      <div className="mt-1.5 flex gap-2">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            id="notebook-search"
            name="q"
            type="search"
            defaultValue={query}
            key={query}
            maxLength={300}
            placeholder="A word, a phrase or a question"
            className="pl-9"
            disabled={Boolean(disabled)}
            aria-describedby={disabled ? 'notebook-search-off' : undefined}
          />
        </div>
        <Button type="submit" pending={pending} disabled={Boolean(disabled)}>
          Search
        </Button>
        {query && (
          <Button variant="ghost" asChild>
            <Link href={pathname} scroll={false} aria-label="Clear search">
              <X aria-hidden className="size-4" />
              <span className="max-sm:sr-only">Clear</span>
            </Link>
          </Button>
        )}
      </div>
      {disabled && (
        <p id="notebook-search-off" className="mt-1.5 text-sm text-ink-muted">
          {disabled}
        </p>
      )}
    </form>
  );
}
