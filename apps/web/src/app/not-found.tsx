import { Button } from '@lumen/ui';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6">
      <h1 className="text-3xl font-semibold">This page doesn’t exist</h1>
      <p className="mt-3 text-ink-muted">The link may be out of date, or the item may have been deleted.</p>
      <div className="mt-8">
        <Button asChild>
          <Link href="/home">Go to Home</Link>
        </Button>
      </div>
    </main>
  );
}
