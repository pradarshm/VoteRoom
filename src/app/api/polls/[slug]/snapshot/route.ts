import { prisma } from "@/lib/db";
import { isDemoPollSlug, RATE_LIMITS } from "@/lib/config";
import {
  attachDeviceCredentialCookie,
  issueDeviceCredential,
  readDeviceCredentialFromHeaders,
  verifyDeviceCredential,
} from "@/lib/device-credential";
import { getShowDemoPolls } from "@/lib/settings";
import { getPublicPollSnapshot } from "@/lib/polls";
import { deriveRateLimitKey, resolveClientIp } from "@/lib/ip";
import { checkRateLimit } from "@/lib/redis";
import {
  attachVoterSessionCookie,
  jsonNoStore,
  readReceiptCookie,
  readVoterSessionId,
} from "@/lib/http";
import { generateOpaqueToken } from "@/lib/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const resolvedIp = resolveClientIp(request.headers);

  const rl = await checkRateLimit({
    bucket: "public-snapshot",
    key: deriveRateLimitKey(resolvedIp.ip),
    limit: RATE_LIMITS.publicRead.limit,
    windowSeconds: RATE_LIMITS.publicRead.windowSeconds,
    failOpen: true,
  });

  if (!rl.allowed) {
    return jsonNoStore(
      { error: "RATE_LIMITED", retryAfterSeconds: rl.retryAfterSeconds },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const pollMeta = await prisma.poll.findUnique({
    where: { slug },
    select: { id: true, status: true, votingMode: true, endsAt: true },
  });

  if (!pollMeta || pollMeta.status === "DRAFT") {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (isDemoPollSlug(slug) && !(await getShowDemoPolls())) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const existingSession = await readVoterSessionId();
  const visitorSeed = existingSession || generateOpaqueToken(24);
  const receiptToken = await readReceiptCookie(pollMeta.id);

  const snapshot = await getPublicPollSnapshot({
    slug,
    rawReceiptToken: receiptToken,
    visitorSeed,
  });

  if (!snapshot) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const response = jsonNoStore(snapshot, { status: 200 });
  if (!existingSession) {
    attachVoterSessionCookie(response, visitorSeed);
  }
  // Issue persistent browser credential on ballot initialization ONLY if absent/invalid.
  // Never overwrite an already valid credential (across tabs, refreshes, or network changes).
  if (pollMeta.votingMode === "DEVICE_BROWSER") {
    const rawDev = readDeviceCredentialFromHeaders(request.headers, pollMeta.id);
    if (!verifyDeviceCredential(pollMeta.id, rawDev).valid) {
      const issued = issueDeviceCredential(pollMeta.id);
      attachDeviceCredentialCookie(
        response,
        pollMeta.id,
        issued.cookieValue,
        pollMeta.endsAt
      );
    }
  }
  return response;
}
