'use client';
import { Button, ErrorState } from '@lumen/ui';

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState action={<Button onClick={reset}>Try again</Button>}>
      Something went wrong while loading this page. Your saved work is safe.
    </ErrorState>
  );
}
