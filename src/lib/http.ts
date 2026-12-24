import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { APP_CONFIG, getReceiptCookieName } from "@/lib/config";
import { generateOpaqueToken } from "@/lib/crypto";

export function isSecureCookieEnv(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  const appUrl = process.env.APP_URL || "";
  return appUrl.startsWith("https://");
}

/**
 * Validates Origin/Referer for state-changing requests to prevent CSRF.
 * Safe-allows requests without Origin only for direct non-browser CLI/test clients
 * when Sec-Fetch-Site is also absent. Browser cross-site requests always carry Origin.
 */
export function verifyRequestOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");

  if (fetchSite && fetchSite === "cross-site") {
    return false;
  }

  if (!origin) {
    // Allow non-browser server-to-server or automated integration tests without Origin.
    // Browsers always send Origin on POST/PUT/PATCH/DELETE fetch calls.
    return fetchSite !== "cross-site";
  }

  const allowedOrigins = new Set<string>();
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid URL
    }
  }
  const host = request.headers.get("host");
  if (host) {
    allowedOrigins.add(`http://${host}`);
    allowedOrigins.add(`https://${host}`);
  }
  if (process.env.NODE_ENV !== "production") {
    allowedOrigins.add("http://localhost:3000");
    allowedOrigins.add("http://127.0.0.1:3000");
  }

  return allowedOrigins.has(origin);
}

/**
 * Reads and parses a bounded JSON request body to prevent oversized payload DoS.
 */
export async function readBoundedJson<T = unknown>(
  request: Request,
  maxBytes = 64 * 1024
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number.parseInt(contentLength, 10) > maxBytes) {
    return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE" };
  }

  try {
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE" };
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (!text.trim()) {
      return { ok: true, data: {} as T };
    }
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: "INVALID_JSON" };
  }
}

export function jsonNoStore(
  body: unknown,
  init: ResponseInit = {}
): NextResponse {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  headers.set("Pragma", "no-cache");
  headers.set("Vary", "Cookie, Accept-Language");
  return NextResponse.json(body, { ...init, headers });
}

export async function readVoterSessionId(): Promise<string | null> {
  const store = await cookies();
  return store.get(APP_CONFIG.voterSessionCookieName)?.value || null;
}

export function attachVoterSessionCookie(
  response: NextResponse,
  sessionId?: string
): string {
  const id = sessionId || generateOpaqueToken(24);
  response.cookies.set(APP_CONFIG.voterSessionCookieName, id, {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: "lax",
    path: "/",
    maxAge: APP_CONFIG.voterSessionTtlDays * 24 * 60 * 60,
  });
  return id;
}

export async function readReceiptCookie(pollId: string): Promise<string | null> {
  const store = await cookies();
  return store.get(getReceiptCookieName(pollId))?.value || null;
}

export function attachReceiptCookie(
  response: NextResponse,
  pollId: string,
  receiptToken: string
): void {
  response.cookies.set(getReceiptCookieName(pollId), receiptToken, {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: "lax",
    path: "/",
    maxAge: 90 * 24 * 60 * 60,
  });
}

export function setAdminSessionCookie(
  response: NextResponse,
  token: string,
  maxAgeSeconds: number
): void {
  response.cookies.set(APP_CONFIG.sessionCookieName, token, {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearAdminSessionCookie(response: NextResponse): void {
  response.cookies.set(APP_CONFIG.sessionCookieName, "", {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Prevent CSV/spreadsheet formula injection (=, +, -, @, tab, CR).
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
