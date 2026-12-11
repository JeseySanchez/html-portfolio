import 'katex/dist/katex.min.css';
import { notFound } from 'next/navigation';
import { SourcesList } from '@/components/research/citation-sources';
import { LessonMarkdown } from '@/lib/markdown/lesson-markdown';

export const metadata = { title: 'Lesson typography' };

/** Every element a generated lesson can contain, for visual and accessibility review. Not served in production. */
const SAMPLE = `Averages are how we summarise a pile of numbers with one value. Choosing the right one changes the story the numbers tell.

## The mean

The **mean** adds every value and divides by how many there are. For values $x_1, \\dots, x_n$:

$$
\\bar{x} = \\frac{1}{n} \\sum_{i=1}^{n} x_i
$$

> [!EXAMPLE]
> Five friends spend 4, 6, 5, 7 and 3 hours a week reading. The mean is $(4+6+5+7+3)/5 = 5$ hours.

### In code

\`\`\`python
def mean(values: list[float]) -> float:
    if not values:
        raise ValueError("mean of an empty list")
    return sum(values) / len(values)
\`\`\`

Use \`statistics.mean\` from the standard library in real code.

> [!TIP]
> Sort the values first when you work by hand: outliers jump out.

## When the mean misleads

| Values | Mean | Median |
|---|---|---|
| 2, 3, 3, 4 | 3 | 3 |
| 2, 3, 3, 400 | 102 | 3 |

1. One extreme value pulls the mean.
2. The median ignores how extreme it is.
   - That makes it *robust*.

> [!WARNING]
> Reporting only the mean of incomes hides how unequal they are.

> [!NOTE]
> Neither average is "right"; each answers a different question.

> [!CHECK]
> Which average better describes a typical house price in a street with one mansion?
>
> Answer: The median, because the mansion's price barely moves it.

---

A plain block quote looks like this:

> Data is not information.
`;

const SID = '00000000-0000-4000-8000-000000000011';
const CITED = `Water crosses a cell membrane by osmosis: it moves toward the side with more dissolved solute [[1]]. A red blood cell placed in pure water therefore swells, and may burst [[2]].

Beyond your sources: think of a sponge dropped into syrup rather than into water. The syrup side "pulls" water out, which is the same reason a cell in salty water shrinks.

## Why it matters

Cells control their volume by moving solutes, and water follows [[1]]. One claim here could not be matched to your notes, so its citation was removed [[?]].
`;
const CITATIONS = [
  { ordinal: 1, sourceId: SID, sourceTitle: 'Molecular biology of the cell, chapter 11', pageStart: 612, pageEnd: 612, at: 120, len: 64, quote: 'Water moves across the membrane toward the region of higher solute concentration.' },
  { ordinal: 2, sourceId: null, sourceTitle: 'Old lecture handout', pageStart: 3, pageEnd: 4, at: 0, len: 40, quote: 'A red cell in distilled water swells and lyses.' },
];

/** ?view=cited shows a lesson written from a notebook's sources: chips, a "beyond your sources" paragraph, the sources list. */
export default async function LessonTypographyPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  if ((await searchParams).view === 'cited') {
    return (
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-10">
        <h1 className="text-[clamp(1.875rem,4vw,2.75rem)] font-semibold leading-[1.1] tracking-[-0.02em]">What osmosis does</h1>
        <p className="mt-3 text-sm text-ink-muted">Lesson 1 of 14, about 15 minutes. From your notebook Cell biology</p>
        <article className="lm-lesson mt-8" data-font="serif" data-width="standard" data-spacing="standard">
          <LessonMarkdown markdown={CITED} citations={CITATIONS} />
        </article>
        <SourcesList citations={CITATIONS} id="lesson-sources" heading="h2" className="mt-10 max-w-[68ch] border-t border-line pt-4" />
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-10">
      <h1 className="text-[clamp(1.875rem,4vw,2.75rem)] font-semibold leading-[1.1] tracking-[-0.02em]">Mean and median</h1>
      <p className="mt-3 text-sm text-ink-muted">Lesson 3 of 12, about 20 minutes</p>
      <section aria-labelledby="goals" className="mt-8 max-w-[68ch] border-l-2 border-mark pl-4">
        <h2 id="goals" className="text-sm font-semibold">
          By the end of this lesson you can
        </h2>
        <ul className="mt-2 space-y-1.5">
          <li>Compute the mean and median of a small data set</li>
          <li>Choose the average that fits the question</li>
        </ul>
      </section>
      <article className="lm-lesson mt-8" data-font="serif" data-width="standard" data-spacing="standard">
        <LessonMarkdown markdown={SAMPLE} />
      </article>
    </main>
  );
}
