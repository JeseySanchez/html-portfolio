import 'katex/dist/katex.min.css';
import { notFound } from 'next/navigation';
import { TutorPanel } from '@/components/tutor/tutor-panel';

export const metadata = { title: 'Tutor panel' };

/**
 * The tutor panel beside a short lesson, for visual, accessibility and interaction review. Not served
 * in production. It talks to /api/tutor/<id> like the real page; end-to-end tests answer those requests.
 */
export default function TutorDesignPage() {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold">Mean and median</h1>
      <div className="mt-6 border-y border-line py-2">
        <TutorPanel lessonId="00000000-0000-4000-8000-000000000001" lessonTitle="Mean and median" articleId="lesson-body" />
      </div>
      <article id="lesson-body" className="lm-lesson mt-8">
        <p>
          The <strong>mean</strong> adds every value and divides by how many there are. The <strong>median</strong> is the middle value once the values are sorted.
        </p>
        <p>When one value is far from the others, the mean moves towards it and the median does not.</p>
      </article>
    </main>
  );
}
