import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getCurrentAdminSession, recordAuditLog } from "@/lib/auth";
import { encryptMfaSecret, generateTotpEnrollment } from "@/lib/crypto";
import { jsonNoStore, verifyRequestOrigin } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const session = await getCurrentAdminSession();
  if (!session) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  // Only allow starting enrollment if MFA isn't enabled yet (or session already passed MFA).
  if (session.mfaEnabled && session.needsMfaChallenge) {
    return jsonNoStore({ error: "MFA_ALREADY_ENABLED" }, { status: 403 });
  }

  const { base32Secret, otpauthUri } = generateTotpEnrollment(session.email);
  const encrypted = encryptMfaSecret(base32Secret);

  await prisma.adminUser.update({
    where: { id: session.adminId },
    data: { mfaSecretEncrypted: encrypted },
  });

  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
    color: { dark: "#0B1020", light: "#FFFFFF" },
  });

  await recordAuditLog({
    adminId: session.adminId,
    action: "ADMIN_MFA_ENROLL_STARTED",
  });

  return jsonNoStore({
    ok: true,
    qrDataUrl,
    manualKey: base32Secret,
  });
}
