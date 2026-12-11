import Link from 'next/link';
import type { MaterialView } from '@/lib/research-types';
import { MaterialReader } from './material-reader';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A study material page (also shown by the design gallery). */
export function MaterialBody({ view }: { view: MaterialView }) {
  const { material, notebook } = view;
  const from = material.sources.map((s) => s.title);
  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${notebook.id}/materials`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {notebook.title}: study materials
        </Link>
        <h1 id="material-title" className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">
          {material.title}
        </h1>
        <p className="mt-2 text-ink-muted">
          {material.kindLabel} from {from.length === 0 ? 'sources since removed' : from.length <= 3 ? from.join(', ') : `${from.slice(0, 2).join(', ')} and ${from.length - 2} more`}. Made {day(material.createdAt)}
          {material.edited ? `, edited ${day(material.updatedAt)}` : ''}.
        </p>
        {material.focus && <p className="mt-1 text-sm text-ink-muted">Focus: {material.focus}</p>}
      </header>
      <MaterialReader view={view} />
    </>
  );
}
