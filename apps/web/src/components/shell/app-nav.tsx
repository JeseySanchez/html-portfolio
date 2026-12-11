'use client';
import { cn } from '@lumen/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Only environments that exist are listed. New ones are added as they ship (no dead links). */
const ITEMS = [
  { href: '/home', label: 'Home' },
  { href: '/paths', label: 'Paths' },
  { href: '/notebooks', label: 'Research' },
  { href: '/flashcards', label: 'Flashcards' },
  { href: '/notes', label: 'Notes' },
  { href: '/goals', label: 'Goals' },
  { href: '/subjects', label: 'Subjects' },
  { href: '/settings', label: 'Settings' },
];

export function AppNav({ orientation }: { orientation: 'vertical' | 'horizontal' }) {
  const pathname = usePathname();
  return (
    <ul className={cn(orientation === 'vertical' ? 'flex flex-col gap-0.5' : 'flex gap-1')}>
      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'block rounded-control px-3 py-2 text-[0.95rem] transition-colors',
                active ? 'bg-surface font-medium text-ink shadow-[inset_2px_0_0_var(--lm-accent)]' : 'text-ink-muted hover:bg-sunken hover:text-ink',
                orientation === 'horizontal' && active && 'shadow-[inset_0_-2px_0_var(--lm-accent)]',
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
