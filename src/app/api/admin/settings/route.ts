import { z } from "zod";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { getShowDemoPolls, setShowDemoPolls } from "@/lib/settings";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSettingsSchema = z.object({
  showDemoPolls: z.boolean(),
});

export async function GET() {
  const admin = await requireFullAdmin();
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const showDemoPolls = await getShowDemoPolls();
  return jsonNoStore({ showDemoPolls });
}

export async function PATCH(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }
  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await readBoundedJson(request, 4 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = updateSettingsSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const previous = await getShowDemoPolls();
  const next = await setShowDemoPolls(parsed.data.showDemoPolls, admin.adminId);

  await recordAuditLog({
    adminId: admin.adminId,
    action: "SITE_SETTING_UPDATED",
    reason: next ? "Demo polls enabled publicly" : "Demo polls hidden publicly",
    changes: {
      setting: "showDemoPolls",
      previous,
      next,
    },
  });

  return jsonNoStore({ ok: true, showDemoPolls: next });
}
