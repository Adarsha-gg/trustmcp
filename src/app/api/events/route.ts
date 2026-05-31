import { recentDecisions, subscribe } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Server-Sent Events stream of trust decisions for the live dashboard. */
export async function GET() {
  const encoder = new TextEncoder();

  let closed = false;
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      // Guarded enqueue: once the client disconnects the controller is closed,
      // and any further enqueue throws. Swallow it and tear down instead of
      // letting it surface as an uncaughtException.
      const push = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      const send = (event: string, data: unknown) =>
        push(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      const unsubscribe = subscribe((d) => send("decision", d));
      const heartbeat = setInterval(() => push(": ping\n\n"), 15000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      send("snapshot", recentDecisions(100));
    },
    // Called by the runtime when the client disconnects / cancels the stream.
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
