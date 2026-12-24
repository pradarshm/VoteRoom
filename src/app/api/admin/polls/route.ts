import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { getDbNow } from "@/lib/polls";
import { getEffectivePollStatus } from "@/lib/tally";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { isValidTimezone, pollCreateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await requireFullAdmin();
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const dbNow = await getDbNow();
  const polls = await prisma.poll.findMany({
    orderBy: [{ updatedAt: "desc" }],
    include: {
      _count: {
        select: {
          candidates: true,
          ballots: true,
          opinions: { where: { moderationState: "PENDING" } },
          invitations: true,
        },
      },
      metricEvents: {
        select: { eventType: true, count: true },
      },
    },
  });

  return jsonNoStore({
    serverNow: dbNow.toISOString(),
    polls: polls.map((p) => {
      const metrics: Record<string, number> = {};
      for (const m of p.metricEvents) {
        metrics[m.eventType] = (metrics[m.eventType] || 0) + m.count;
      }
      return {
        id: p.id,
        slug: p.slug,
        title: p.title,
        titleHi: p.titleHi,
        status: p.status,
        effectiveStatus: getEffectivePollStatus(p, dbNow),
        votingMode: p.votingMode,
        resultVisibility: p.resultVisibility,
        activityMode: p.activityMode,
        opinionMode: p.opinionMode,
        isFeatured: p.isFeatured,
        startsAt: p.startsAt.toISOString(),
        endsAt: p.endsAt.toISOString(),
        closedAt: p.closedAt ? p.closedAt.toISOString() : null,
        timezone: p.timezone,
        candidateCount: p._count.candidates,
        totalVotes: p._count.ballots,
        pendingOpinions: p._count.opinions,
        invitationCount: p._count.invitations,
        metrics,
        updatedAt: p.updatedAt.toISOString(),
      };
    }),
  });
}

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await readBoundedJson(request, 32 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }

  const parsed = pollCreateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore(
      { error: "VALIDATION_ERROR", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const data = parsed.data;

  if (!isValidTimezone(data.timezone)) {
    return jsonNoStore({ error: "INVALID_TIMEZONE" }, { status: 400 });
  }

  const currentVersion = Number.parseInt(
    process.env.ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION || "1",
    10
  );

  try {
    const created = await prisma.poll.create({
      data: {
        title: data.title,
        titleHi: data.titleHi || null,
        slug: data.slug,
        description: data.description || null,
        descriptionHi: data.descriptionHi || null,
        rules: data.rules || null,
        rulesHi: data.rulesHi || null,
        bannerKey: data.bannerKey || null,
        status: "DRAFT",
        votingMode: data.votingMode,
        resultVisibility: data.resultVisibility,
        activityMode: data.activityMode,
        opinionMode: data.opinionMode,
        shuffleCandidates: data.shuffleCandidates,
        isFeatured: data.isFeatured,
        startsAt: new Date(data.startsAt),
        endsAt: new Date(data.endsAt),
        timezone: data.timezone,
        contactEmail: data.contactEmail || null,
        privacyNotice: data.privacyNotice || null,
        privacyNoticeHi: data.privacyNoticeHi || null,
        eligibilitySecretVersion: currentVersion,
        createdById: admin.adminId,
      },
    });

    await recordAuditLog({
      adminId: admin.adminId,
      pollId: created.id,
      action: "POLL_CREATED",
      changes: {
        slug: created.slug,
        votingMode: created.votingMode,
        resultVisibility: created.resultVisibility,
        activityMode: created.activityMode,
        opinionMode: created.opinionMode,
      },
    });

    return jsonNoStore({ ok: true, poll: created }, { status: 201 });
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
