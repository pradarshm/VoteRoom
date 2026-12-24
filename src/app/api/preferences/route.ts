import { z } from "zod";
import { APP_CONFIG } from "@/lib/config";
import {
  isSecureCookieEnv,
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";

export const runtime = "nodejs";

const prefSchema = z.object({
  lang: z.enum(["en", "hi"]).optional(),
  theme: z.enum(["dark", "light"]).optional(),
});

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }
  const body = await readBoundedJson(request, 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = prefSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const response = jsonNoStore({ ok: true });
  if (parsed.data.lang) {
    response.cookies.set(APP_CONFIG.langCookieName, parsed.data.lang, {
      httpOnly: false,
      secure: isSecureCookieEnv(),
      sameSite: "lax",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
  }
  if (parsed.data.theme) {
    response.cookies.set(APP_CONFIG.themeCookieName, parsed.data.theme, {
      httpOnly: false,
      secure: isSecureCookieEnv(),
      sameSite: "lax",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
  }
  return response;
}
