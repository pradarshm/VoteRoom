import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { generateInvitationCode, hashInvitationCode } from "@/lib/crypto";
import { getDbNow } from "@/lib/polls";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { invitationBatchSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const dbNow = await getDbNow();
  // Return strictly metadata — raw codes are NEVER stored and NEVER linked to ballots.
  const invitations = await prisma.invitationCode.findMany({
    where: { pollId: id },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      batchId: true,
      label: true,
      expiresAt: true,
      revokedAt: true,
      redeemedAt: true,
      createdAt: true,
    },
    take: 500,
  });

  const rows = invitations.map((inv) => {
    let status: "AVAILABLE" | "REDEEMED" | "REVOKED" | "EXPIRED" = "AVAILABLE";
    if (inv.redeemedAt) status = "REDEEMED";
    else if (inv.revokedAt) status = "REVOKED";
    else if (inv.expiresAt <= dbNow) status = "EXPIRED";
    return {
      id: inv.id,
      batchId: inv.batchId,
      label: inv.label,
      status,
      expiresAt: inv.expiresAt.toISOString(),
      revokedAt: inv.revokedAt?.toISOString() || null,
      redeemedAt: inv.redeemedAt?.toISOString() || null,
      createdAt: inv.createdAt.toISOString(),
    };
  });

  const summary = {
    total: rows.length,
    available: rows.filter((r) => r.status === "AVAILABLE").length,
    redeemed: rows.filter((r) => r.status === "REDEEMED").length,
    revoked: rows.filter((r) => r.status === "REVOKED").length,
    expired: rows.filter((r) => r.status === "EXPIRED").length,
  };

  return jsonNoStore({ summary, invitations: rows });
}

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
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (poll.votingMode !== "INVITATION") {
    return jsonNoStore(
      { error: "POLL_NOT_INVITATION_MODE" },
      { status: 400 }
    );
  }
  if (poll.status === "ARCHIVED" || poll.status === "CLOSED") {
    return jsonNoStore({ error: "POLL_CLOSED_OR_ARCHIVED" }, { status: 409 });
  }

  const body = await readBoundedJson(request, 8 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = invitationBatchSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore(
      { error: "VALIDATION_ERROR", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const expiresAt = new Date(parsed.data.expiresAt);
  if (expiresAt.getTime() <= Date.now()) {
    return jsonNoStore(
      { error: "EXPIRY_MUST_BE_FUTURE" },
      { status: 400 }
    );
  }

  const batchId = crypto.randomUUID();
  const generated: Array<{ label: string; code: string; expiresAt: string }> = [];
  const dbRows: Array<{
    pollId: string;
    codeDigest: string;
    batchId: string;
    label: string;
    expiresAt: Date;
  }> = [];

  for (let i = 1; i <= parsed.data.count; i += 1) {
    const rawCode = generateInvitationCode();
    const label = `${parsed.data.labelPrefix} ${i}`;
    generated.push({
      label,
      code: rawCode,
      expiresAt: expiresAt.toISOString(),
    });
    dbRows.push({
      pollId: id,
      codeDigest: hashInvitationCode(id, rawCode),
      batchId,
      label,
      expiresAt,
    });
  }

  await prisma.invitationCode.createMany({ data: dbRows });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "INVITATIONS_GENERATED",
    changes: {
      batchId,
      count: generated.length,
      expiresAt: expiresAt.toISOString(),
    },
  });

  // One-time private download response — raw codes are NEVER persisted or logged.
  return jsonNoStore(
    {
      ok: true,
      batchId,
      count: generated.length,
      oneTimeNotice:
        "Save these codes securely now. VoteRoom stores only cryptographic digests and cannot show these raw codes again.",
      codes: generated,
    },
    { status: 201 }
  );
}
