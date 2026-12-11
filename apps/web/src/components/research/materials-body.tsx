import { Badge, EmptyState } from '@lumen/ui';
import Link from 'next/link';
import type { MaterialRowView, MaterialsPanelView } from '@/lib/research-types';
import { MaterialMaker } from './material-maker';

const made = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function StateBadge({ m }: { m: MaterialRowView }) {
  if (m.state === 'queued' || m.state === 'writing') return <Badge tone="accent">Being written</Badge>;
  if (m.state === 'failed') return <Badge className="bg-danger-soft text-danger">Didn’t finish</Badge>;
  return m.edited ? <Badge>Edited</Badge> : null;
}

/** A notebook's study materials: making one, and the list (also shown by the design gallery). */
export function MaterialsBody({ view }: { view: MaterialsPanelView }) {
  const disabled = !view.available
    ? 'Making study materials isn’t available right now.'
    : view.room <= 0
      ? 'This notebook has 50 study materials, the most it can hold. Delete one to make another.'
      : null;
  return (
    <>
      <header className="max-w-[68ch]">
        <Link href={`/notebooks/${view.notebook.id}`} className="text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          {view.notebook.title}
        </Link>
        <h1 className="mt-1 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-tight tracking-[-0.02em]">Study materials</h1>
        <p className="mt-2 text-ink-muted">Summaries, guides and more, written from your sources with every point cited. You can edit them once they’re made.</p>
      </header>
      <div className="grid max-w-5xl items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <section aria-labelledby="materials-heading" className="lg:order-2">
          <h2 id="materials-heading" className="text-lg font-semibold">
            Yours
          </h2>
          {view.materials.length === 0 ? (
            <p className="mt-2 text-ink-muted">Nothing made yet. What you make appears here.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {view.materials.map((m) => (
                <li key={m.id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <Link href={`/materials/${m.id}`} className="font-medium underline-offset-4 hover:underline">
                      {m.title}
                    </Link>
                    <StateBadge m={m} />
                  </div>
                  <p className="mt-0.5 text-sm text-ink-muted">
                    {m.kindLabel}, from {m.sourceCount === 1 ? '1 source' : `${m.sourceCount} sources`}, made {made(m.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="lg:order-1">
          {view.sources.length === 0 ? (
            <EmptyState title="No sources ready yet">Study materials can be made once a source in this notebook has finished processing.</EmptyState>
          ) : (
            <MaterialMaker view={view} disabled={disabled} />
          )}
        </div>
      </div>
    </>
  );
}
