import { getCurrentAdminSession } from "@/lib/auth";
import { jsonNoStore } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentAdminSession();
  if (!session) {
    return jsonNoStore({ authenticated: false }, { status: 401 });
  }
  return jsonNoStore({
    authenticated: true,
    admin: {
      id: session.adminId,
      email: session.email,
      name: session.name,
      role: session.role,
      mfaEnabled: session.mfaEnabled,
      mfaVerified: session.mfaVerified,
      needsMfaChallenge: session.needsMfaChallenge,
      needsMfaEnrollment: session.needsMfaEnrollment,
    },
  });
}
