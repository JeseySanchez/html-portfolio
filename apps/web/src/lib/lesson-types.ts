/** Mirrors `LessonLiveState` in @lumen/core (kept here so client components don't import server code). */
export type LessonLive =
  | { state: 'none' }
  | { state: 'queued'; jobId: string }
  | { state: 'generating'; jobId: string; content: string; progress: number }
  | { state: 'ready'; versionId: string | null }
  | { state: 'failed'; jobId: string; message: string };
