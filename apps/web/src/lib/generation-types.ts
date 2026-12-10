/** Shape returned by GET /api/generations/[id] (shared with client components). */
export interface GenerationStatus {
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  stage: string | null;
  errorMessage: string | null;
  pathId: string | null;
}
