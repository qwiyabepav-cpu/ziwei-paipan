import { verifyRequestAuth } from '@/lib/server/auth';
import { subscribeSyncEvents } from '@/lib/server/events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KEEPALIVE_INTERVAL_MS = 25_000;

/** 实时 SSE 事件流：推送 sync-updated 与 library-updated 变更通知 */
export async function GET(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req, { allowQueryToken: true });
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

      const onAbort = () => {
        cleanup();
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (keepaliveTimer !== null) {
          clearInterval(keepaliveTimer);
          keepaliveTimer = null;
        }
        if (unsubscribe !== null) {
          unsubscribe();
          unsubscribe = null;
        }
        req.signal?.removeEventListener('abort', onAbort);
        try {
          controller.close();
        } catch {
          // 流可能已由客户端断开
        }
      };

      cleanupFn = cleanup;

      const safeEnqueue = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup();
        }
      };

      if (req.signal?.aborted) {
        cleanup();
        return;
      }

      req.signal?.addEventListener('abort', onAbort, { once: true });

      safeEnqueue(`event: connected\ndata: ${JSON.stringify({ ok: true, serverTime: Date.now() })}\n\n`);

      unsubscribe = subscribeSyncEvents((event, data) => {
        safeEnqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      });

      keepaliveTimer = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
      }, KEEPALIVE_INTERVAL_MS);
      keepaliveTimer.unref?.();
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
