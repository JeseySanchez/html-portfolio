import Link from 'next/link';

/** The wordmark: a lit dot (the "lumen") over a lowercase name set in the interface face. */
export function Wordmark({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]" aria-label="Lumen home">
      <svg aria-hidden viewBox="0 0 20 20" className="size-5">
        <circle cx="10" cy="10" r="9" className="fill-mark" />
        <circle cx="10" cy="10" r="3.2" className="fill-ink" />
      </svg>
      lumen
    </Link>
  );
}
