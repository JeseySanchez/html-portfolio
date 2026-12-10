import { tutorService } from '@lumen/core';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceContext } from '@/server/context';
import { isSameOrigin } from '@/server/origin';
import { errorResponse, NO_STORE, readJson } from '@/server/service-errors';
import { getSessionUser } from '@/server/session';

export const dynamic = 'force-dynamic';

/**
 * Asks the tutor a question: { content, mode, quote? }. The answer streams back as NDJSON
 * (one TutorStreamEvent per line). Closing the request stops the answer; what was written is kept.
 * The model is called only from here, on the server; the API key never reaches the browser.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ lessonId: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  const { lessonId } = await params;
  const parsed = await readJson(request);
  if (!parsed.ok) return NextResponse.json({ error: 'validation', message: 'The message could not be read.' }, { status: 400, headers: NO_STORE });

  let turn: Awaited<ReturnType<typeof tutorService.startTurn>>;
  try {
    turn = await tutorService.startTurn(serviceContext(), user.id, lessonId, parsed.body);
  } catch (error) {
    return errorResponse(error, 'tutor');
  }

  const abort = new AbortController();
  request.signal.addEventListener('abort', () => abort.abort(), { once: true });
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The browser went away; the service still records the answer as stopped.
        }
      };
      // Runs to the end even if the browser disconnects, so the stored answer is always finished.
      for await (const event of turn.stream(abort.signal)) send(event);
      try {
        controller.close();
      } catch {
        // already closed
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(body, { headers: { ...NO_STORE, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' } });
}
