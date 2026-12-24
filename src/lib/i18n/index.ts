import { en } from "@/lib/i18n/en";
import { hi } from "@/lib/i18n/hi";
import type { Dictionary, Locale } from "@/lib/i18n/types";

export type { Dictionary, Locale };

export function normalizeLocale(input?: string | null): Locale {
  return input === "hi" ? "hi" : "en";
}

export function getDictionary(locale: Locale): Dictionary {
  return locale === "hi" ? hi : en;
}

export function formatTemplate(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_, k) =>
    Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : `{${k}}`
  );
}

export function formatDateTime(
  isoDate: string | Date,
  timezone: string,
  locale: Locale
): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
      timeZone: timezone || "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatCoarseRelativeTime(
  coarseBucketIso: string | Date,
  serverNowIso: string | Date,
  dict: Dictionary
): string {
  const bucketMs =
    typeof coarseBucketIso === "string"
      ? new Date(coarseBucketIso).getTime()
      : coarseBucketIso.getTime();
  const nowMs =
    typeof serverNowIso === "string"
      ? new Date(serverNowIso).getTime()
      : serverNowIso.getTime();
  const diffMinutes = Math.max(0, Math.floor((nowMs - bucketMs) / 60_000));

  if (diffMinutes < 6) return dict.activity.justNow;
  if (diffMinutes < 12) return dict.activity.fewMinutesAgo;
  if (diffMinutes < 20) return dict.activity.aboutTenMinutesAgo;
  if (diffMinutes < 60) return dict.activity.withinHour;
  if (diffMinutes < 24 * 60) return dict.activity.earlierToday;
  return dict.activity.earlier;
}

export function pickLocalized(
  locale: Locale,
  english: string | null | undefined,
  hindi: string | null | undefined
): string {
  if (locale === "hi" && hindi && hindi.trim().length > 0) return hindi;
  return english || "";
}
