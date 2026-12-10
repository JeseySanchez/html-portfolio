import 'katex/dist/katex.min.css';
import { notFound } from 'next/navigation';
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

export default function LessonTypographyPage() {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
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
