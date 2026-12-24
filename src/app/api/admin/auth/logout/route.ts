import {
  getCurrentAdminSession,
  recordAuditLog,
  revokeAdminSession,
} from "@/lib/auth";
import {
  clearAdminSessionCookie,
  jsonNoStore,
  verifyRequestOrigin,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const session = await getCurrentAdminSession();
  if (session) {
    await revokeAdminSession(session.sessionId);
    await recordAuditLog({
      adminId: session.adminId,
      action: "ADMIN_LOGOUT",
    });
  }

  const response = jsonNoStore({ ok: true });
  clearAdminSessionCookie(response);
  return response;
}
