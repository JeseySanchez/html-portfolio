import 'katex/dist/katex.min.css';
import { assessmentsService, flashcardsService, lessonsService, notesService, ServiceError } from '@lumen/core';
import { Badge, Button, Notice } from '@lumen/ui';
import { ChevronLeft, ChevronRight, CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { QuizSection } from '@/components/assessments/quiz-section';
import { LessonFlashcards } from '@/components/flashcards/lesson-flashcards';
import { AddNoteButton, BookmarkButton, LessonNotes } from '@/components/notes/notes-controls';
import { CompleteLesson, ReadingSettingsDialog, RewriteLesson } from '@/components/lessons/lesson-controls';
import { LessonLive } from '@/components/lessons/lesson-live';
import { ReadingTracker } from '@/components/lessons/reading-tracker';
import { SourcesList } from '@/components/research/citation-sources';
import { TutorPanel } from '@/components/tutor/tutor-panel';
import { LessonMarkdown } from '@/lib/markdown/lesson-markdown';
import { LESSON_KIND_LABEL } from '@/lib/paths';
import { formatMinutes } from '@/lib/time';
import { aiEnabled, serviceContext } from '@/server/context';
import { requireOnboardedUser } from '@/server/session';

async function load(lessonId: string) {
  const { user } = await requireOnboardedUser();
  try {
    const view = await lessonsService.getLesson(serviceContext(), user.id, lessonId);
    const ctx = serviceContext();
    const [quizzes, notes, cards] = view.content
      ? await Promise.all([
          assessmentsService.getScopeSummary(ctx, user.id, { kind: 'lesson_quiz', lessonId }),
          notesService.getLessonNotes(ctx, user.id, lessonId),
          flashcardsService.getLessonCards(ctx, user.id, lessonId),
        ])
      : [null, null, null];
    return { view, quizzes, notes, cards, now: ctx.now().getTime(), closed: null };
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    if (error instanceof ServiceError && error.code === 'conflict') return { view: null, quizzes: null, notes: null, cards: null, now: 0, closed: error.message };
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ lessonId: string }> }): Promise<Metadata> {
  const { view } = await load((await params).lessonId);
  return { title: view?.lesson.title ?? 'Lesson' };
}

const ADJUSTMENT_NOTE: Record<string, string> = {
  simpler: 'This version was rewritten to be simpler.',
  deeper: 'This version was rewritten to go deeper.',
  more_examples: 'This version was rewritten with more examples.',
  fresh: 'This version explains the lesson from a new angle.',
};

export default async function LessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { view, quizzes, notes, cards, now, closed } = await load((await params).lessonId);
  if (!view) {
    return (
      <Notice title="This lesson isn’t open yet" className="max-w-xl">
        {closed}{' '}
        <Link href="/paths" className="text-accent underline underline-offset-4">
          Go to your paths
        </Link>
      </Notice>
    );
  }

  const { path, module, lesson, position, previous, next, content, live, progress, reading } = view;
  const canGenerate = aiEnabled();
  const busy = live.state === 'queued' || live.state === 'generating';
  const readingAttrs = { 'data-font': reading.font, 'data-width': reading.width, 'data-spacing': reading.spacing };
  const completed = progress?.status === 'completed';
  const resumeAt = progress && !completed && Number(progress.last_position) > 0.08 && Number(progress.last_position) < 0.95 ? Number(progress.last_position) : null;

  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <li>
            <Link href={`/paths/${path.id}`} className="underline-offset-4 hover:text-ink hover:underline">
              {path.title}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>{module.title}</li>
        </ol>
      </nav>

      <header className="mt-5">
        <div className="flex flex-wrap items-center gap-2">
          {lesson.kind !== 'lesson' && <Badge>{LESSON_KIND_LABEL[lesson.kind]}</Badge>}
          {completed && (
            <Badge tone="accent">
              <CircleCheck aria-hidden className="mr-1 size-3.5" />
              Read
            </Badge>
          )}
        </div>
        <h1 className="mt-3 max-w-[28ch] text-[clamp(1.875rem,4vw,2.75rem)] font-semibold leading-[1.1] tracking-[-0.02em]">{lesson.title}</h1>
        <p className="mt-3 text-sm text-ink-muted">
          Lesson {position.index + 1} of {position.total}, about {formatMinutes(lesson.estMinutes)}
          {view.notebook && (
            <>
              . From your notebook{' '}
              <Link href={`/notebooks/${view.notebook.id}`} className="font-medium text-ink underline-offset-4 hover:underline">
                {view.notebook.title}
              </Link>
            </>
          )}
        </p>
      </header>

      {lesson.objectives.length > 0 && (
        <section aria-labelledby="goals" className="mt-8 max-w-[68ch] border-l-2 border-mark pl-4">
          <h2 id="goals" className="text-sm font-semibold">
            By the end of this lesson you can
          </h2>
          <ul className="mt-2 space-y-1.5">
            {lesson.objectives.map((o) => (
              <li key={o.id}>{o.statement}</li>
            ))}
          </ul>
        </section>
      )}

      {content ? (
        <>
          <div className="mt-8 flex flex-wrap items-center gap-2 border-y border-line py-2">
            <ReadingSettingsDialog settings={reading} />
            <TutorPanel lessonId={lesson.id} lessonTitle={lesson.title} articleId="lesson-body" />
            {notes && (
              <>
                <AddNoteButton articleId="lesson-body" />
                <BookmarkButton lessonId={lesson.id} articleId="lesson-body" bookmark={notes.bookmark} />
              </>
            )}
            {canGenerate && view.canRewrite && !busy && <RewriteLesson lessonId={lesson.id} />}
            <p className="ml-auto text-xs text-ink-muted">
              Written with AI{content.fromSources ? ' from your sources' : ''}
              {content.version > 1 ? `, version ${content.version}` : ''}. It can contain mistakes.
            </p>
          </div>
          {(busy || live.state === 'failed') && <LessonLive lessonId={lesson.id} initial={live} canGenerate={canGenerate} mode="banner" />}
          {content.adjustment && <p className="mt-6 text-sm text-ink-muted">{ADJUSTMENT_NOTE[content.adjustment]}</p>}
          <ReadingTracker lessonId={lesson.id} articleId="lesson-body" resumeAt={resumeAt} />
          <article id="lesson-body" className="lm-lesson mt-8" {...readingAttrs}>
            <LessonMarkdown markdown={content.markdown} citations={content.fromSources ? view.citations : undefined} />
          </article>
          {content.fromSources && <SourcesList citations={view.citations} id="lesson-sources" heading="h2" className="mt-10 max-w-[68ch] border-t border-line pt-4" />}
        </>
      ) : (
        <LessonLive lessonId={lesson.id} initial={live} canGenerate={canGenerate} readingAttrs={readingAttrs} />
      )}

      <footer className="mt-14 border-t border-line pt-8">
        {content && notes && <LessonNotes lessonId={lesson.id} notes={notes.notes} />}
        {content && quizzes && (
          <section id="quiz" aria-labelledby="quiz-heading" className="mb-10">
            <h2 id="quiz-heading" className="text-lg font-semibold">
              Check your understanding
            </h2>
            <p className="mt-1 mb-4 max-w-[60ch] text-sm text-ink-muted">Five questions on this lesson, with an explanation after each answer.</p>
            <QuizSection scope={{ kind: 'lesson_quiz', lessonId: lesson.id }} pathId={path.id} summary={quizzes} canGenerate={canGenerate} />
          </section>
        )}
        {content && cards && <LessonFlashcards view={cards} canGenerate={canGenerate} now={now} />}
        {content && <CompleteLesson lessonId={lesson.id} completed={completed} nextTitle={next?.title ?? null} />}
        <nav aria-label="Lessons" className="mt-8 flex flex-wrap justify-between gap-4">
          {previous ? (
            <Button asChild variant="ghost">
              <Link href={`/lessons/${previous.id}`}>
                <ChevronLeft aria-hidden className="size-4" />
                <span>
                  <span className="sr-only">Previous lesson: </span>
                  {previous.title}
                </span>
              </Link>
            </Button>
          ) : (
            <span />
          )}
          {next && (
            <Button asChild variant="ghost">
              <Link href={`/lessons/${next.id}`}>
                <span>
                  <span className="sr-only">Next lesson: </span>
                  {next.title}
                </span>
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            </Button>
          )}
        </nav>

        <section aria-labelledby="module-outline" className="mt-12">
          <h2 id="module-outline" className="text-sm font-semibold">
            In this module: {module.title}
          </h2>
          <ol className="mt-3 space-y-1.5 text-sm">
            {view.moduleLessons.map((l) => (
              <li key={l.id} className="flex items-center gap-2">
                {l.completed ? <CircleCheck aria-label="Read" className="size-4 shrink-0 text-success" /> : <span className="size-4 shrink-0" aria-hidden />}
                {l.id === lesson.id ? (
                  <span aria-current="page" className="font-medium">
                    {l.title}
                  </span>
                ) : (
                  <Link href={`/lessons/${l.id}`} className="text-ink-muted underline-offset-4 hover:text-ink hover:underline">
                    {l.title}
                  </Link>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-ink-muted">
            {position.completedCount} of {position.total} lessons in this path read.
          </p>
        </section>
      </footer>
    </>
  );
}
