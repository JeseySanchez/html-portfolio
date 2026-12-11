import { Badge, Button } from '@lumen/ui';
import { Check, X } from 'lucide-react';
import Link from 'next/link';
import type { AssessmentView } from '@/lib/assessment-types';
import { InlineMarkdown, StemMarkdown } from '@/lib/markdown/inline-markdown';
import { PassageNote } from '@/components/research/passage-note';
import { AnswerForm, CreateAssessment, FocusHere, StartAttempt } from './assessment-controls';

const TYPE_LABEL = { mcq: 'Multiple choice', true_false: 'True or false', fill_blank: 'Fill in the blank', short_answer: 'Short answer' } as const;
const percent = (n: number) => `${Math.round(n * 100)}%`;

type Question = AssessmentView['questions'][number];
type Answer = AssessmentView['answers'][string];

function Verdict({ answer }: { answer: Answer }) {
  const partial = answer.grader === 'ai' && answer.score > 0 && answer.score < 1;
  return (
    <p className={`flex items-center gap-2 font-semibold ${answer.isCorrect ? 'text-success' : 'text-danger'}`}>
      {answer.isCorrect ? <Check aria-hidden className="size-5" /> : <X aria-hidden className="size-5" />}
      {answer.isCorrect ? (partial ? 'Mostly right' : 'Correct') : partial ? 'Partly right' : 'Not quite'}
      {answer.grader === 'ai' && <span className="font-normal text-ink-muted">({percent(answer.score)} of the points)</span>}
    </p>
  );
}

/** A question the learner has answered: their answer, the right one, and why. */
function AnsweredQuestion({ q, answer }: { q: Question; answer: Answer }) {
  const given = answer.answer;
  return (
    <div className="mt-4 space-y-4">
      {q.type === 'mcq' && answer.correct.type === 'mcq' && (
        <ul className="space-y-2" aria-label="Options">
          {q.options.map((o, i) => {
            const chosen = given.choice === i;
            const right = answer.correct.type === 'mcq' && answer.correct.correctOption === i;
            return (
              <li
                key={i}
                className={`flex items-start gap-3 rounded-control border px-3.5 py-3 ${right ? 'border-success bg-success-soft' : chosen ? 'border-danger bg-danger-soft' : 'border-line'}`}
              >
                <span className="mt-0.5 w-5 shrink-0" aria-hidden>
                  {right ? <Check className="size-4 text-success" /> : chosen ? <X className="size-4 text-danger" /> : null}
                </span>
                <span>
                  <InlineMarkdown text={o} />
                  {(chosen || right) && (
                    <span className="sr-only">
                      {' '}
                      ({[chosen && 'your answer', right && 'correct answer'].filter(Boolean).join(', ')})
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {q.type === 'true_false' && answer.correct.type === 'true_false' && (
        <p>
          You answered <strong>{given.value ? 'true' : 'false'}</strong>. The statement is <strong>{answer.correct.correctBoolean ? 'true' : 'false'}</strong>.
        </p>
      )}
      {q.type === 'fill_blank' && answer.correct.type === 'fill_blank' && (
        <p>
          You wrote <strong>{String(given.value ?? '')}</strong>.{' '}
          {!answer.isCorrect && (
            <>
              Accepted: <strong>{answer.correct.acceptedAnswers.join(', ')}</strong>.
            </>
          )}
        </p>
      )}
      {q.type === 'short_answer' && (
        <div className="space-y-3">
          <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap text-ink-muted">{String(given.text ?? '')}</blockquote>
          {answer.rubric && (
            <ul className="space-y-1.5" aria-label="What a good answer covers">
              {answer.rubric.map((r) => (
                <li key={r.criterion} className="flex items-start gap-2 text-sm">
                  {r.met ? <Check aria-label="Covered" className="mt-0.5 size-4 shrink-0 text-success" /> : <X aria-label="Missing" className="mt-0.5 size-4 shrink-0 text-danger" />}
                  <span>
                    {r.criterion}
                    {r.note && <span className="block text-ink-muted">{r.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {answer.feedback && <p>{answer.feedback}</p>}
        </div>
      )}
      <Verdict answer={answer} />
      <div className="rounded-panel bg-sunken px-4 py-3">
        <p className="text-sm font-semibold">Why</p>
        <div className="mt-1">
          <StemMarkdown text={answer.explanation} />
        </div>
        {answer.correct.type === 'short_answer' && (
          <>
            <p className="mt-3 text-sm font-semibold">A strong answer</p>
            <p className="mt-1">{answer.correct.modelAnswer}</p>
          </>
        )}
      </div>
      {answer.passage && <PassageNote passage={answer.passage} />}
    </div>
  );
}

/** The quiz or test itself: start, the questions answered so far, the current one, and the result. */
export function AssessmentBody({ view, canGenerate }: { view: AssessmentView; canGenerate: boolean }) {
  const { assessment, path, module, lesson, notebook, questions, attempt, answers, summary, history } = view;
  const answeredCount = Object.keys(answers).length;
  const inProgress = attempt?.status === 'in_progress';
  const current = inProgress ? questions.find((q) => !answers[q.id]) : undefined;
  const lastAnswered = inProgress ? [...questions].reverse().find((q) => answers[q.id]) : undefined;
  const scope = lesson ? { kind: 'lesson_quiz' as const, lessonId: lesson.id } : module ? { kind: 'module_test' as const, moduleId: module.id } : null;
  const practiceHref = notebook ? `/notebooks/${notebook.id}/practice` : null;
  const visible = inProgress ? questions.filter((q) => answers[q.id] || q.id === current?.id) : attempt ? questions : [];
  const weak = summary?.byConcept.filter((c) => c.share < 0.7) ?? [];

  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        {notebook && practiceHref ? (
          <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <li>
              <Link href={`/notebooks/${notebook.id}`} className="underline-offset-4 hover:text-ink hover:underline">
                {notebook.title}
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li>
              <Link href={practiceHref} className="underline-offset-4 hover:text-ink hover:underline">
                Cards and quizzes
              </Link>
            </li>
          </ol>
        ) : path && module ? (
          <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <li>
              <Link href={`/paths/${path.id}`} className="underline-offset-4 hover:text-ink hover:underline">
                {path.title}
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li>{module.title}</li>
            {lesson && (
              <>
                <li aria-hidden>/</li>
                <li>
                  <Link href={`/lessons/${lesson.id}`} className="underline-offset-4 hover:text-ink hover:underline">
                    {lesson.title}
                  </Link>
                </li>
              </>
            )}
          </ol>
        ) : null}
      </nav>

      <header className="mt-5 max-w-[68ch]">
        <Badge>{assessment.kind === 'lesson_quiz' ? 'Lesson quiz' : assessment.kind === 'source_quiz' ? 'Quiz from your sources' : 'Module test'}</Badge>
        <h1 className="mt-3 text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold leading-[1.15] tracking-[-0.02em]">{assessment.title}</h1>
        <p className="mt-3 text-sm text-ink-muted">
          {assessment.questionCount} questions. You see whether you’re right, and why, after each one. Written with AI; it can contain mistakes.
        </p>
      </header>

      {!attempt && (
        <section className="mt-8 max-w-[68ch] space-y-4">
          <p>Answer from what you remember, without looking back at {notebook ? 'your sources' : 'the lesson'}: recalling is what makes it stick.</p>
          <StartAttempt assessmentId={assessment.id} label="Start" />
        </section>
      )}

      {summary && attempt && (
        <FocusHere id={`summary-${attempt.id}`} className="mt-8 max-w-[68ch]">
          <section aria-labelledby="result" className="rounded-panel border border-line p-5">
            <h2 id="result" className="text-lg font-semibold">
              {summary.correctCount} of {summary.total} correct ({percent(summary.score)})
            </h2>
            <p className="mt-1 text-ink-muted">
              {summary.passed ? 'You know this well. A retake in a few days will help it last.' : 'Some of this hasn’t settled yet. Review the parts below, then try again.'}
            </p>
            {summary.byConcept.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold">By topic</h3>
                <ul className="mt-2 space-y-1 text-sm">
                  {summary.byConcept.map((c) => (
                    <li key={c.id} className="flex justify-between gap-4">
                      <span>{c.name}</span>
                      <span className={c.share < 0.7 ? 'text-danger' : 'text-ink-muted'}>
                        {Math.round(c.earned * 10) / 10} of {c.possible}
                      </span>
                    </li>
                  ))}
                </ul>
                {weak.length > 0 && lesson && (
                  <p className="mt-3 text-sm">
                    <Link href={`/lessons/${lesson.id}`} className="text-accent underline underline-offset-4">
                      Go back to the lesson
                    </Link>{' '}
                    or ask its tutor about {weak.map((c) => c.name).join(', ')}.
                  </p>
                )}
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-start gap-3">
              <StartAttempt assessmentId={assessment.id} label="Retake" variant="secondary" />
              {view.canCreateMore && canGenerate && scope && path && <CreateAssessment scope={scope} pathId={path.id} label="New questions" variant="ghost" />}
              {view.canCreateMore && practiceHref && (
                <Button asChild variant="ghost">
                  <Link href={`${practiceHref}#make`}>Make a new quiz</Link>
                </Button>
              )}
            </div>
            {history.length > 1 && (
              <p className="mt-4 text-sm text-ink-muted">
                Earlier scores: {history
                  .slice(1)
                  .map((h) => percent(h.score))
                  .join(', ')}
              </p>
            )}
          </section>
        </FocusHere>
      )}

      {attempt && (
        <ol className="mt-10 max-w-[68ch] space-y-10" aria-label="Questions">
          {visible.map((q) => {
            const answer = answers[q.id];
            const body = (
              <>
                <p className="text-sm text-ink-muted">
                  Question {q.position} of {questions.length}, {TYPE_LABEL[q.type].toLowerCase()}
                </p>
                <div className="mt-2 text-lg">
                  <StemMarkdown text={q.stem} />
                </div>
                {answer ? (
                  <AnsweredQuestion q={q} answer={answer} />
                ) : inProgress && q.id === current?.id ? (
                  <AnswerForm
                    assessmentId={assessment.id}
                    attemptId={attempt.id}
                    questionId={q.id}
                    type={q.type}
                    options={q.options.map((o, i) => (
                      <InlineMarkdown key={i} text={o} />
                    ))}
                    aiGrading={view.aiGrading}
                  />
                ) : (
                  <p className="mt-3 text-sm text-ink-muted">Not answered.</p>
                )}
              </>
            );
            return (
              <li key={q.id} id={q.id === current?.id ? 'question-current' : undefined} className="border-t border-line pt-6">
                {q.id === lastAnswered?.id && answer ? <FocusHere id={`answer-${attempt.id}-${q.id}`}>{body}</FocusHere> : body}
              </li>
            );
          })}
        </ol>
      )}

      {inProgress && current && answeredCount > 0 && (
        <p className="mt-8 text-sm text-ink-muted" aria-live="polite">
          {answeredCount} of {questions.length} answered.
        </p>
      )}

      <footer className="mt-14 border-t border-line pt-6">
        <Button asChild variant="ghost">
          {practiceHref ? (
            <Link href={practiceHref}>Back to cards and quizzes</Link>
          ) : (
            <Link href={lesson ? `/lessons/${lesson.id}` : `/paths/${path?.id}`}>{lesson ? 'Back to the lesson' : 'Back to the path'}</Link>
          )}
        </Button>
      </footer>
    </>
  );
}
