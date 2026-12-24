import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { getDbNow } from "@/lib/polls";
import { computeTally, getEffectivePollStatus } from "@/lib/tally";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { isValidTimezone, pollUpdateDraftSchema } from "@/lib/validation";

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
  const poll = await prisma.poll.findUnique({
    where: { id },
    include: {
      candidates: { orderBy: { sortOrder: "asc" } },
      metricEvents: true,
    },
  });

  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const dbNow = await getDbNow();
  const effectiveStatus = getEffectivePollStatus(poll, dbNow);
  const isClosed = effectiveStatus === "CLOSED" || effectiveStatus === "ARCHIVED";

  const [groupedCounts, hourlyRows, pendingOpinions, totalOpinions, inviteStats] =
    await Promise.all([
      prisma.ballot.groupBy({
        by: ["candidateId"],
        where: { pollId: poll.id },
        _count: { id: true },
      }),
      prisma.$queryRaw<Array<{ hour_bucket: Date; cnt: bigint }>>`
        SELECT "hourBucket" AS hour_bucket, COUNT(*)::bigint AS cnt
        FROM "Ballot"
        WHERE "pollId" = ${poll.id}
        GROUP BY "hourBucket"
        ORDER BY "hourBucket" ASC
        LIMIT 72
      `,
      prisma.opinion.count({
        where: { pollId: poll.id, moderationState: "PENDING" },
      }),
      prisma.opinion.count({
        where: { pollId: poll.id, moderationState: { not: "REMOVED" } },
      }),
      prisma.invitationCode.findMany({
        where: { pollId: poll.id },
        select: { expiresAt: true, revokedAt: true, redeemedAt: true },
      }),
    ]);

  const countMap = new Map<string, number>();
  for (const row of groupedCounts) countMap.set(row.candidateId, row._count.id);

  const tally = computeTally(
    poll.candidates.map((c) => ({
      id: c.id,
      name: c.name,
      votes: countMap.get(c.id) || 0,
      sortOrder: c.sortOrder,
    })),
    { isClosed }
  );

  const metrics: Record<string, number> = {
    DUPLICATE_IP: 0,
    DUPLICATE_DEVICE: 0,
    MISSING_DEVICE_CREDENTIAL: 0,
    DUPLICATE_INVITATION: 0,
    INVALID_INVITATION: 0,
    RATE_LIMITED: 0,
    SUSPICIOUS_BURST: 0,
    VERIFICATION_FAILED: 0,
    VERIFICATION_OUTAGE: 0,
    CLOSED_POLL_ATTEMPT: 0,
  };
  for (const m of poll.metricEvents) {
    metrics[m.eventType] = (metrics[m.eventType] || 0) + m.count;
  }

  let invRedeemed = 0;
  let invRevoked = 0;
  let invExpired = 0;
  let invAvailable = 0;
  for (const inv of inviteStats) {
    if (inv.redeemedAt) invRedeemed += 1;
    else if (inv.revokedAt) invRevoked += 1;
    else if (inv.expiresAt <= dbNow) invExpired += 1;
    else invAvailable += 1;
  }

  return jsonNoStore({
    serverNow: dbNow.toISOString(),
    poll: {
      ...poll,
      effectiveStatus,
      startsAt: poll.startsAt.toISOString(),
      endsAt: poll.endsAt.toISOString(),
      publishedAt: poll.publishedAt?.toISOString() || null,
      pausedAt: poll.pausedAt?.toISOString() || null,
      closedAt: poll.closedAt?.toISOString() || null,
      archivedAt: poll.archivedAt?.toISOString() || null,
      retentionDeleteAfter: poll.retentionDeleteAfter?.toISOString() || null,
      eligibilityCleanedAt: poll.eligibilityCleanedAt?.toISOString() || null,
      createdAt: poll.createdAt.toISOString(),
      updatedAt: poll.updatedAt.toISOString(),
      candidates: poll.candidates.map((c) => ({
        ...c,
        ...(tally.byCandidateId[c.id] || {
          votes: 0,
          percentage: 0,
          percentageLabel: "0.0%",
          rank: 0,
          isTied: false,
          isLeader: false,
          isWinner: false,
        }),
      })),
    },
    tally,
    hourlyTrend: hourlyRows.map((r) => ({
      hourBucket: new Date(r.hour_bucket).toISOString(),
      count: Number(r.cnt),
    })),
    opinionsSummary: {
      pending: pendingOpinions,
      active: totalOpinions,
    },
    invitationsSummary: {
      total: inviteStats.length,
      available: invAvailable,
      redeemed: invRedeemed,
      revoked: invRevoked,
      expired: invExpired,
    },
    metrics,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  if (poll.status !== "DRAFT") {
    return jsonNoStore(
      {
        error: "POLL_FROZEN_AFTER_PUBLISH",
        message:
          "Published polls are frozen. Duplicate this poll into a fresh draft to make changes.",
      },
      { status: 409 }
    );
  }

  const body = await readBoundedJson(request, 32 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = pollUpdateDraftSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore(
      { error: "VALIDATION_ERROR", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const data = parsed.data;

  const nextStart = data.startsAt ? new Date(data.startsAt) : poll.startsAt;
  const nextEnd = data.endsAt ? new Date(data.endsAt) : poll.endsAt;
  if (nextEnd.getTime() <= nextStart.getTime()) {
    return jsonNoStore(
      { error: "INVALID_DATE_RANGE", message: "Closing time must be after opening time." },
      { status: 400 }
    );
  }
  if (data.timezone && !isValidTimezone(data.timezone)) {
    return jsonNoStore({ error: "INVALID_TIMEZONE" }, { status: 400 });
  }

  try {
    const updated = await prisma.poll.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.titleHi !== undefined ? { titleHi: data.titleHi || null } : {}),
        ...(data.slug !== undefined ? { slug: data.slug } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        ...(data.descriptionHi !== undefined ? { descriptionHi: data.descriptionHi || null } : {}),
        ...(data.rules !== undefined ? { rules: data.rules || null } : {}),
        ...(data.rulesHi !== undefined ? { rulesHi: data.rulesHi || null } : {}),
        ...(data.bannerKey !== undefined ? { bannerKey: data.bannerKey || null } : {}),
        ...(data.votingMode !== undefined ? { votingMode: data.votingMode } : {}),
        ...(data.resultVisibility !== undefined ? { resultVisibility: data.resultVisibility } : {}),
        ...(data.activityMode !== undefined ? { activityMode: data.activityMode } : {}),
        ...(data.opinionMode !== undefined ? { opinionMode: data.opinionMode } : {}),
        ...(data.shuffleCandidates !== undefined ? { shuffleCandidates: data.shuffleCandidates } : {}),
        ...(data.isFeatured !== undefined ? { isFeatured: data.isFeatured } : {}),
        ...(data.startsAt !== undefined ? { startsAt: nextStart } : {}),
        ...(data.endsAt !== undefined ? { endsAt: nextEnd } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
        ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail || null } : {}),
        ...(data.privacyNotice !== undefined ? { privacyNotice: data.privacyNotice || null } : {}),
        ...(data.privacyNoticeHi !== undefined ? { privacyNoticeHi: data.privacyNoticeHi || null } : {}),
      },
    });

    await recordAuditLog({
      adminId: admin.adminId,
      pollId: id,
      action:
        data.votingMode !== undefined && data.votingMode !== poll.votingMode
          ? "POLL_VOTING_MODE_CHANGED"
          : "POLL_DRAFT_UPDATED",
      changes: {
        ...(data as Record<string, unknown>),
        ...(data.votingMode !== undefined && data.votingMode !== poll.votingMode
          ? { previousVotingMode: poll.votingMode, nextVotingMode: data.votingMode }
          : {}),
      },
    });

    return jsonNoStore({ ok: true, poll: updated });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return jsonNoStore({ error: "SLUG_ALREADY_EXISTS" }, { status: 409 });
    }
    return jsonNoStore({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

/**
 * Safely deletes a poll permanently ONLY when no accepted ballots exist and the poll
 * is either a DRAFT or an empty ARCHIVED poll. Published polls with ballots are
 * strictly protected against cascading deletion and must be archived instead.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await readBoundedJson(request, 2 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const confirmDelete = Boolean(
    body.data &&
      typeof body.data === "object" &&
      (body.data as { confirmDelete?: unknown }).confirmDelete === true
  );
  if (!confirmDelete) {
    return jsonNoStore(
      { error: "CONFIRM_DELETE_REQUIRED", message: "Explicit delete confirmation is required." },
      { status: 400 }
    );
  }

  const txOutcome = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ id: string; slug: string; title: string; status: string }>
    >`
      SELECT "id", "slug", "title", "status"
      FROM "Poll"
      WHERE "id" = ${id}
      FOR UPDATE
    `;

    const poll = locked[0];
    if (!poll) {
      return { ok: false as const, status: 404, error: "POLL_NOT_FOUND" };
    }

    const ballotCount = await tx.ballot.count({ where: { pollId: id } });
    if (ballotCount > 0) {
      return {
        ok: false as const,
        status: 409,
        error: "CANNOT_DELETE_POLL_WITH_BALLOTS",
        message:
          "This poll has accepted ballots and cannot be deleted. Archive it instead to keep ballots immutable.",
      };
    }

    if (poll.status !== "DRAFT" && poll.status !== "ARCHIVED") {
      return {
        ok: false as const,
        status: 409,
        error: "ARCHIVE_BEFORE_DELETE",
        message:
          "Published polls must be closed and archived before permanent deletion.",
      };
    }

    await tx.invitationCode.deleteMany({ where: { pollId: id } });
    await tx.eligibilityClaim.deleteMany({ where: { pollId: id } });
    await tx.submissionReceipt.deleteMany({ where: { pollId: id } });
    await tx.opinion.deleteMany({ where: { pollId: id } });
    await tx.candidate.deleteMany({ where: { pollId: id } });
    await tx.poll.delete({ where: { id } });

    return { ok: true as const, deleted: poll };
  });

  if (!txOutcome.ok) {
    return jsonNoStore(
      { error: txOutcome.error, message: txOutcome.message },
      { status: txOutcome.status }
    );
  }

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: null,
    action: "POLL_DELETED",
    reason: "Permanent deletion of empty draft/archived poll",
    changes: {
      deletedPollId: txOutcome.deleted.id,
      slug: txOutcome.deleted.slug,
      title: txOutcome.deleted.title,
      previousStatus: txOutcome.deleted.status,
    },
  });

  return jsonNoStore({ ok: true, deletedId: txOutcome.deleted.id });
}
