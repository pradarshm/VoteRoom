import { prisma } from "@/lib/db";
import { isDemoPollSlug } from "@/lib/config";
import {
  attachDeviceCredentialCookie,
  issueDeviceCredential,
  readDeviceCredentialFromHeaders,
  verifyDeviceCredential,
} from "@/lib/device-credential";
import { getShowDemoPolls } from "@/lib/settings";
import { jsonNoStore } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/polls/[slug]/device-credential
 * Initializes a persistent, poll-scoped, signed HttpOnly browser credential
 * ONLY when votingMode === DEVICE_BROWSER and no valid credential exists yet.
 * Never overwrites an existing valid credential (even across tabs or network changes).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  if (isDemoPollSlug(slug) && !(await getShowDemoPolls())) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const poll = await prisma.poll.findUnique({
    where: { slug },
    select: { id: true, status: true, votingMode: true, endsAt: true },
  });

  if (!poll || poll.status === "DRAFT") {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  if (poll.votingMode !== "DEVICE_BROWSER") {
    return jsonNoStore({
      votingMode: poll.votingMode,
      credentialRequired: false,
      cookiePresent: true,
    });
  }

  const rawCookie = readDeviceCredentialFromHeaders(request.headers, poll.id);
  const existing = verifyDeviceCredential(poll.id, rawCookie);

  if (existing.valid) {
    // Already established — NEVER replace an existing valid credential!
    return jsonNoStore({
      votingMode: poll.votingMode,
      credentialRequired: true,
      cookiePresent: true,
      issued: false,
    });
  }

  const issued = issueDeviceCredential(poll.id);
  const response = jsonNoStore({
    votingMode: poll.votingMode,
    credentialRequired: true,
    cookiePresent: false,
    issued: true,
  });
  attachDeviceCredentialCookie(response, poll.id, issued.cookieValue, poll.endsAt);
  return response;
}

/**
 * POST /api/polls/[slug]/device-credential
 * Verifies whether the browser persisted and sent back the first-party cookie
 * so the UI can warn voters with blocked cookies BEFORE they attempt to submit.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  if (isDemoPollSlug(slug) && !(await getShowDemoPolls())) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const poll = await prisma.poll.findUnique({
    where: { slug },
    select: { id: true, status: true, votingMode: true },
  });

  if (!poll || poll.status === "DRAFT") {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  if (poll.votingMode !== "DEVICE_BROWSER") {
    return jsonNoStore({ cookieReady: true, credentialRequired: false });
  }

  const rawCookie = readDeviceCredentialFromHeaders(request.headers, poll.id);
  const check = verifyDeviceCredential(poll.id, rawCookie);
  return jsonNoStore({
    cookieReady: check.valid,
    credentialRequired: true,
    reason: check.valid ? null : check.reason,
  });
}
