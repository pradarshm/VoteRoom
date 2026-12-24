import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { jsonNoStore, verifyRequestOrigin } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; inviteId: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id, inviteId } = await context.params;
  const invite = await prisma.invitationCode.findFirst({
    where: { id: inviteId, pollId: id },
  });
  if (!invite) {
    return jsonNoStore({ error: "INVITATION_NOT_FOUND" }, { status: 404 });
  }
  if (invite.redeemedAt) {
    return jsonNoStore(
      { error: "ALREADY_REDEEMED" },
      { status: 409 }
    );
  }
  if (invite.revokedAt) {
    return jsonNoStore({ ok: true, alreadyRevoked: true });
  }

  await prisma.invitationCode.update({
    where: { id: invite.id },
    data: { revokedAt: new Date() },
  });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "INVITATION_REVOKED",
    changes: { inviteId: invite.id, batchId: invite.batchId },
  });

  return jsonNoStore({ ok: true });
}
