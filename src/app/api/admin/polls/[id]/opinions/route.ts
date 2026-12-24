import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { publishPollUpdate } from "@/lib/redis";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { opinionModerationSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await requireFullAdmin();
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const opinions = await prisma.opinion.findMany({
    where: { pollId: id },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      body: true,
      publicConsent: true,
      moderationState: true,
      timeBucket: true,
      moderatedAt: true,
    },
    take: 200,
  });

  return jsonNoStore({
    opinions: opinions.map((o) => ({
      ...o,
      timeBucket: o.timeBucket.toISOString(),
      moderatedAt: o.moderatedAt?.toISOString() || null,
    })),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN", "MODERATOR"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await readBoundedJson(request, 4 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }

  const raw = body.data as { opinionId?: string; action?: string; reason?: string };
  if (!raw || typeof raw.opinionId !== "string") {
    return jsonNoStore({ error: "OPINION_ID_REQUIRED" }, { status: 400 });
  }

  const parsed = opinionModerationSchema.safeParse({
    action: raw.action,
    reason: raw.reason,
  });
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_MODERATION_ACTION" }, { status: 400 });
  }

  const opinion = await prisma.opinion.findFirst({
    where: { id: raw.opinionId, pollId: id },
    include: { poll: { select: { opinionMode: true } } },
  });
  if (!opinion) {
    return jsonNoStore({ error: "OPINION_NOT_FOUND" }, { status: 404 });
  }

  // Enforce explicit voter opt-in before approving any opinion for public display.
  if (parsed.data.action === "approve") {
    if (opinion.poll.opinionMode !== "MODERATED_PUBLIC") {
      return jsonNoStore(
        { error: "POLL_OPINIONS_NOT_PUBLIC" },
        { status: 400 }
      );
    }
    if (!opinion.publicConsent) {
      return jsonNoStore(
        { error: "VOTER_CONSENT_REQUIRED_FOR_PUBLIC_DISPLAY" },
        { status: 400 }
      );
    }
  }

  const nextState =
    parsed.data.action === "approve"
      ? "APPROVED"
      : parsed.data.action === "hide"
        ? "HIDDEN"
        : "REMOVED";

  // Moderating or removing an opinion NEVER touches Ballot rows or vote totals.
  const updated = await prisma.opinion.update({
    where: { id: opinion.id },
    data: {
      moderationState: nextState,
      moderatedById: admin.adminId,
      moderatedAt: new Date(),
      ...(nextState === "REMOVED" ? { body: "[Removed by moderator]" } : {}),
    },
    select: {
      id: true,
      moderationState: true,
      publicConsent: true,
      timeBucket: true,
      moderatedAt: true,
    },
  });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: `OPINION_${nextState}`,
    reason: parsed.data.reason || null,
    changes: { opinionId: opinion.id, nextState },
  });

  await publishPollUpdate(id);

  return jsonNoStore({ ok: true, opinion: updated });
}
