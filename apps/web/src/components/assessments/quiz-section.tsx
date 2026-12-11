import type { AssessmentScope, AssessmentScopeSummary } from '@/lib/assessment-types';
import { Button, Notice } from '@lumen/ui';
import Link from 'next/link';
import { GenerationProgress } from '@/components/paths/generation-progress';
import { toGenerationStatus } from '@/lib/paths';
import { CreateAssessment, StartAttempt } from './assessment-controls';

const percent = (n: number) => `${Math.round(n * 100)}%`;

/**
 * The quiz area for a lesson or a module: the question sets made so far with the learner's best
 * score, a set being written (live progress), or a button to make one.
 */
export function QuizSection({
  scope,
  pathId,
  summary,
  canGenerate,
  compact = false,
}: {
  scope: AssessmentScope;
  pathId: string;
  summary: AssessmentScopeSummary;
  canGenerate: boolean;
  compact?: boolean;
}) {
  const noun = scope.kind === 'lesson_quiz' ? 'quiz' : 'test';
  const count = scope.kind === 'lesson_quiz' ? 5 : 10;
  const { sets, job } = summary;
  const writing = job && (job.status === 'queued' || job.status === 'running');

  return (
    <div className="space-y-3">
      {sets.length > 0 && (
        <ul className="space-y-2">
          {sets.map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Link href={`/assessments/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                {sets.length > 1 ? `Question set ${sets.length - i}` : s.title}
              </Link>
              <span className="text-sm text-ink-muted">
                {s.questionCount} questions
                {s.bestScore !== null ? `, best ${percent(s.bestScore)}` : s.inProgress ? ', in progress' : ', not taken yet'}
              </span>
              {s.inProgress ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/assessments/${s.id}#question-current`}>Continue</Link>
                </Button>
              ) : s.attempts === 0 ? (
                <StartAttempt assessmentId={s.id} label={`Take the ${noun}`} variant="secondary" />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {writing && job && <GenerationProgress jobId={job.id} initial={toGenerationStatus(job)} onSuccess="refresh" label="Quiz progress" compact />}
      {job?.status === 'failed' && <Notice tone="error">{job.error_message ?? `The ${noun} couldn’t be written.`}</Notice>}

      {!writing && canGenerate && summary.hasMaterial && summary.canCreateMore && (
        <CreateAssessment
          scope={scope}
          pathId={pathId}
          label={sets.length === 0 ? `Make a ${count}-question ${noun}` : 'New questions'}
          variant={sets.length === 0 && !compact ? 'primary' : 'ghost'}
        />
      )}
      {sets.length === 0 && !summary.hasMaterial && (
        <p className="text-sm text-ink-muted">{scope.kind === 'lesson_quiz' ? 'The quiz is written from the lesson once it’s ready.' : 'Open a lesson in this module first; the test is written from the lessons.'}</p>
      )}
      {sets.length === 0 && summary.hasMaterial && !canGenerate && <p className="text-sm text-ink-muted">Quizzes can’t be written right now.</p>}
    </div>
  );
}
