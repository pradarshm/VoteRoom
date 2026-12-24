import { generateOpaqueToken } from "@/lib/crypto";
import {
  attachReceiptCookie,
  attachVoterSessionCookie,
  jsonNoStore,
  readBoundedJson,
  readVoterSessionId,
  verifyRequestOrigin,
} from "@/lib/http";
import { submitVote } from "@/lib/vote";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const { slug } = await context.params;
  const parsedBody = await readBoundedJson(request, 16 * 1024);
  if (!parsedBody.ok) {
    return jsonNoStore(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  const existingSession = await readVoterSessionId();
  const voterSessionId = existingSession || generateOpaqueToken(24);

  const result = await submitVote({
    pollSlug: slug,
    rawBody: parsedBody.data,
    headers: request.headers,
    voterSessionId,
  });

  if (!result.ok) {
    const headers: Record<string, string> = {};
    if (result.retryAfterSeconds) {
      headers["Retry-After"] = String(result.retryAfterSeconds);
    }
    return jsonNoStore(
      {
        accepted: false,
        error: result.code,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      { status: result.status, headers }
    );
  }

  const response = jsonNoStore(
    {
      accepted: true,
      replay: result.replay,
      // Receipt is delivered exclusively as an HttpOnly scoped cookie — never leaked in URLs.
      receiptStored: true,
    },
    { status: result.replay ? 200 : 201 }
  );

  if (!existingSession) {
    attachVoterSessionCookie(response, voterSessionId);
  }
  attachReceiptCookie(response, result.pollId, result.receiptToken);
  return response;
}
