import { prisma } from "@/lib/db";
import { isDemoPollSlug } from "@/lib/config";
import { getShowDemoPolls } from "@/lib/settings";
import { getDbNow, verifyPollReceipt } from "@/lib/polls";
import { createRedisSubscriber, getPollChannel } from "@/lib/redis";
import { readReceiptCookie } from "@/lib/http";
import { getEffectivePollStatus } from "@/lib/tally";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Server-Sent Events (SSE) stream for live updates.
 * - Sends ONLY safe invalidation signals (`event: refresh`) — never ballot or voter data.
 * - Enforces visibility privacy: viewers who cannot see live results do NOT receive
 *   per-vote invalidation events (preventing timing inference attacks).
 * - Coalesces rapid bursts with a 250ms debounce.
 * - Disables proxy buffering via `X-Accel-Buffering: no`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { slug },
    select: {
      id: true,
      status: true,
      resultVisibility: true,
      startsAt: true,
      endsAt: true,
    },
  });

  if (!poll || poll.status === "DRAFT") {
    return new Response("Not Found", { status: 404 });
  }
  if (isDemoPollSlug(slug) && !(await getShowDemoPolls())) {
    return new Response("Not Found", { status: 404 });
  }

  const receiptToken = await readReceiptCookie(poll.id);
  const hasValidReceipt = await verifyPollReceipt(poll.id, receiptToken);
  const dbNow = await getDbNow();
  const effectiveStatus = getEffectivePollStatus(poll, dbNow);
  const isClosed = effectiveStatus === "CLOSED" || effectiveStatus === "ARCHIVED";

  // Allow live per-vote refresh signals ONLY if viewer is authorized to see live totals.
  const canStreamVoteSignals =
    poll.resultVisibility === "LIVE" ||
    (poll.resultVisibility === "AFTER_VOTING" && hasValidReceipt) ||
    isClosed;

  const encoder = new TextEncoder();
  const channel = getPollChannel(poll.id);

  let closed = false;
  let subscriber: ReturnType<typeof createRedisSubscriber> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let closeBoundaryTimer: ReturnType<typeof setTimeout> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          cleanup();
        }
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (debounceTimer) clearTimeout(debounceTimer);
        if (closeBoundaryTimer) clearTimeout(closeBoundaryTimer);
        if (subscriber) {
          subscriber.unsubscribe(channel).catch(() => {});
          subscriber.quit().catch(() => {});
          subscriber = null;
        }
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      request.signal.addEventListener("abort", cleanup);

      sendEvent("connected", {
        serverTime: new Date().toISOString(),
        liveSignals: canStreamVoteSignals,
      });

      // Automatically emit a refresh when the poll hits its start or close boundary.
      const nowMs = dbNow.getTime();
      const nextBoundaryMs =
        effectiveStatus === "SCHEDULED"
          ? poll.startsAt.getTime() - nowMs
          : effectiveStatus === "LIVE" || effectiveStatus === "PAUSED"
            ? poll.endsAt.getTime() - nowMs
            : -1;

      if (nextBoundaryMs > 0 && nextBoundaryMs < 24 * 60 * 60 * 1000) {
        closeBoundaryTimer = setTimeout(() => {
          sendEvent("refresh", { reason: "boundary" });
        }, nextBoundaryMs + 250);
      }

      if (canStreamVoteSignals) {
        try {
          subscriber = createRedisSubscriber();
          await subscriber.subscribe(channel);
          subscriber.on("message", (msgChannel) => {
            if (msgChannel !== channel || closed) return;
            if (debounceTimer) return;
            debounceTimer = setTimeout(() => {
              debounceTimer = null;
              sendEvent("refresh", { reason: "update" });
            }, 250);
          });
        } catch {
          // Keep stream alive with heartbeat fallback; client will still poll gracefully.
        }
      }

      // Heartbeat keeps proxies alive and helps hidden-results clients catch status changes.
      heartbeatTimer = setInterval(() => {
        sendEvent("heartbeat", { ts: Date.now() });
      }, 20_000);
    },
    cancel() {
      closed = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      if (closeBoundaryTimer) clearTimeout(closeBoundaryTimer);
      if (subscriber) {
        subscriber.unsubscribe(channel).catch(() => {});
        subscriber.quit().catch(() => {});
        subscriber = null;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform, private",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
