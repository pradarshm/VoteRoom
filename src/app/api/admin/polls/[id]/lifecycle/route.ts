import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { APP_CONFIG } from "@/lib/config";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { publishPollUpdate } from "@/lib/redis";
import { getEffectivePollStatus } from "@/lib/tally";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { pollLifecycleSchema, slugify } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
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
  const body = await readBoundedJson(request, 8 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = pollLifecycleSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_ACTION" }, { status: 400 });
  }

  const { action, reason, confirmIrreversibleClose } = parsed.data;

  // Duplicate works on any poll status and creates a fresh DRAFT with zero votes.
  if (action === "duplicate") {
    const source = await prisma.poll.findUnique({
      where: { id },
      include: { candidates: { orderBy: { sortOrder: "asc" } } },
    });
    if (!source) {
      return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
    }

    const suffix = crypto.randomBytes(2).toString("hex");
    const newSlug = `${slugify(source.slug).slice(0, 60)}-copy-${suffix}`;
    const now = new Date();
    const defaultStart = new Date(now.getTime() + 10 * 60_000);
    const defaultEnd = new Date(now.getTime() + 24 * 60 * 60_000);

    const duplicated = await prisma.poll.create({
      data: {
        title: `${source.title} (Copy)`,
        titleHi: source.titleHi ? `${source.titleHi} (कॉपी)` : null,
        slug: newSlug,
        description: source.description,
        descriptionHi: source.descriptionHi,
        rules: source.rules,
        rulesHi: source.rulesHi,
        bannerKey: source.bannerKey,
        status: "DRAFT",
        votingMode: source.votingMode,
        resultVisibility: source.resultVisibility,
        activityMode: source.activityMode,
        opinionMode: source.opinionMode,
        shuffleCandidates: source.shuffleCandidates,
        isFeatured: false,
        startsAt: defaultStart,
        endsAt: defaultEnd,
        timezone: source.timezone,
        contactEmail: source.contactEmail,
        privacyNotice: source.privacyNotice,
        privacyNoticeHi: source.privacyNoticeHi,
        eligibilitySecretVersion: Number.parseInt(
          process.env.ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION || "1",
          10
        ),
        createdById: admin.adminId,
        candidates: {
          create: source.candidates.map((c, idx) => ({
            name: c.name,
            nameHi: c.nameHi,
            bio: c.bio,
            bioHi: c.bioHi,
            photoKey: c.photoKey,
            photoFocalX: c.photoFocalX,
            photoFocalY: c.photoFocalY,
            sortOrder: idx,
          })),
        },
      },
    });

    await recordAuditLog({
      adminId: admin.adminId,
      pollId: duplicated.id,
      action: "POLL_DUPLICATED",
      reason: reason || `Duplicated from ${source.slug}`,
      changes: { sourcePollId: source.id, newSlug: duplicated.slug },
    });

    return jsonNoStore({ ok: true, poll: duplicated }, { status: 201 });
  }

  // Serialized lifecycle transitions using Poll row lock (prevents race with live votes).
  const retentionDays = Number.parseInt(
    process.env.ELIGIBILITY_RETENTION_DAYS || "30",
    10
  );

  const txResult = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<
      Array<{
        id: string;
        slug: string;
        status: string;
        votingMode: string;
        startsAt: Date;
        endsAt: Date;
        isFeatured: boolean;
        db_now: Date;
      }>
    >`
      SELECT "id", "slug", "status", "votingMode", "startsAt", "endsAt", "isFeatured", NOW() AS db_now
      FROM "Poll"
      WHERE "id" = ${id}
      FOR UPDATE
    `;

    const poll = lockedRows[0];
    if (!poll) {
      return { ok: false as const, status: 404, error: "POLL_NOT_FOUND" };
    }

    const dbNow = new Date(poll.db_now);
    const effectiveStatus = getEffectivePollStatus(
      {
        status: poll.status as
          | "DRAFT"
          | "SCHEDULED"
          | "LIVE"
          | "PAUSED"
          | "CLOSED"
          | "ARCHIVED",
        startsAt: new Date(poll.startsAt),
        endsAt: new Date(poll.endsAt),
      },
      dbNow
    );

    if (action === "feature" || action === "unfeature") {
      if (poll.status === "DRAFT" || poll.status === "ARCHIVED") {
        return {
          ok: false as const,
          status: 409,
          error: "CANNOT_FEATURE_DRAFT_OR_ARCHIVED",
        };
      }
      if (action === "feature") {
        await tx.poll.updateMany({
          where: { isFeatured: true, id: { not: id } },
          data: { isFeatured: false },
        });
      }
      const updated = await tx.poll.update({
        where: { id },
        data: { isFeatured: action === "feature" },
      });
      return {
        ok: true as const,
        poll: updated,
        auditAction: action === "feature" ? "POLL_FEATURED" : "POLL_UNFEATURED",
        changes: { isFeatured: updated.isFeatured },
      };
    }

    if (poll.status === "ARCHIVED") {
      return { ok: false as const, status: 409, error: "POLL_ARCHIVED_READONLY" };
    }

    if (action === "schedule" || action === "start") {
      if (poll.status !== "DRAFT" && poll.status !== "SCHEDULED") {
        return {
          ok: false as const,
          status: 409,
          error: "INVALID_STATE_TRANSITION",
        };
      }

      const candidateCount = await tx.candidate.count({ where: { pollId: id } });
      if (
        candidateCount < APP_CONFIG.minCandidates ||
        candidateCount > APP_CONFIG.maxCandidates
      ) {
        return {
          ok: false as const,
          status: 400,
          error: `Poll must have between ${APP_CONFIG.minCandidates} and ${APP_CONFIG.maxCandidates} candidates before publishing.`,
        };
      }

      const endsAt = new Date(poll.endsAt);
      if (endsAt.getTime() <= dbNow.getTime()) {
        return {
          ok: false as const,
          status: 400,
          error: "CLOSING_TIME_IN_PAST",
        };
      }

      if (poll.votingMode === "INVITATION") {
        const activeInvites = await tx.invitationCode.count({
          where: {
            pollId: id,
            revokedAt: null,
            redeemedAt: null,
            expiresAt: { gt: dbNow },
          },
        });
        if (activeInvites === 0) {
          return {
            ok: false as const,
            status: 400,
            error: "INVITATION_CODES_REQUIRED_BEFORE_PUBLISH",
          };
        }
      }

      const nextStartsAt =
        action === "start" && new Date(poll.startsAt).getTime() > dbNow.getTime()
          ? dbNow
          : new Date(poll.startsAt);

      if (poll.isFeatured) {
        await tx.poll.updateMany({
          where: { isFeatured: true, id: { not: id } },
          data: { isFeatured: false },
        });
      }

      const nextStatus =
        action === "schedule" && nextStartsAt.getTime() > dbNow.getTime()
          ? "SCHEDULED"
          : "LIVE";

      const updated = await tx.poll.update({
        where: { id },
        data: {
          status: nextStatus,
          startsAt: nextStartsAt,
          publishedAt: dbNow,
        },
      });

      return {
        ok: true as const,
        poll: updated,
        auditAction: action === "schedule" ? "POLL_SCHEDULED" : "POLL_STARTED",
        changes: { previousStatus: poll.status, nextStatus },
      };
    }

    if (action === "pause") {
      if (effectiveStatus !== "LIVE" && effectiveStatus !== "SCHEDULED") {
        return {
          ok: false as const,
          status: 409,
          error: "CAN_ONLY_PAUSE_LIVE_OR_SCHEDULED",
        };
      }
      const updated = await tx.poll.update({
        where: { id },
        data: { status: "PAUSED", pausedAt: dbNow },
      });
      return {
        ok: true as const,
        poll: updated,
        auditAction: "POLL_PAUSED",
        changes: { previousStatus: poll.status, nextStatus: "PAUSED" },
      };
    }

    if (action === "resume") {
      if (poll.status !== "PAUSED") {
        return { ok: false as const, status: 409, error: "POLL_NOT_PAUSED" };
      }
      // Pausing NEVER extends endsAt; resume is strictly forbidden after expiry.
      if (new Date(poll.endsAt).getTime() <= dbNow.getTime()) {
        return {
          ok: false as const,
          status: 409,
          error: "CANNOT_RESUME_AFTER_EXPIRY",
        };
      }
      const nextStatus =
        new Date(poll.startsAt).getTime() > dbNow.getTime() ? "SCHEDULED" : "LIVE";
      const updated = await tx.poll.update({
        where: { id },
        data: { status: nextStatus, pausedAt: null },
      });
      return {
        ok: true as const,
        poll: updated,
        auditAction: "POLL_RESUMED",
        changes: { previousStatus: poll.status, nextStatus },
      };
    }

    if (action === "close") {
      if (poll.status === "DRAFT") {
        return { ok: false as const, status: 409, error: "CANNOT_CLOSE_DRAFT" };
      }
      if (poll.status === "CLOSED") {
        return { ok: false as const, status: 409, error: "ALREADY_CLOSED" };
      }
      if (!confirmIrreversibleClose) {
        return {
          ok: false as const,
          status: 400,
          error: "CONFIRM_IRREVERSIBLE_CLOSE_REQUIRED",
        };
      }
      const retentionDeleteAfter = new Date(
        dbNow.getTime() + retentionDays * 24 * 60 * 60 * 1000
      );
      const updated = await tx.poll.update({
        where: { id },
        data: {
          status: "CLOSED",
          closedAt: dbNow,
          retentionDeleteAfter,
        },
      });
      return {
        ok: true as const,
        poll: updated,
        auditAction: "POLL_CLOSED",
        changes: {
          previousStatus: poll.status,
          nextStatus: "CLOSED",
          closedAt: dbNow.toISOString(),
        },
      };
    }

    if (action === "archive") {
      if (effectiveStatus !== "CLOSED" && poll.status !== "DRAFT") {
        return {
          ok: false as const,
          status: 409,
          error: "CLOSE_BEFORE_ARCHIVE",
        };
      }
      const updated = await tx.poll.update({
        where: { id },
        data: {
          status: "ARCHIVED",
          archivedAt: dbNow,
          isFeatured: false,
        },
      });
      return {
        ok: true as const,
        poll: updated,
        auditAction: "POLL_ARCHIVED",
        changes: { previousStatus: poll.status, nextStatus: "ARCHIVED" },
      };
    }

    return { ok: false as const, status: 400, error: "UNSUPPORTED_ACTION" };
  });

  if (!txResult.ok) {
    return jsonNoStore({ error: txResult.error }, { status: txResult.status });
  }

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: txResult.auditAction,
    reason,
    changes: txResult.changes,
  });

  await publishPollUpdate(id);

  return jsonNoStore({ ok: true, poll: txResult.poll });
}
