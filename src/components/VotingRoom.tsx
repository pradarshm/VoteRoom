"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  EyeOff,
  Globe,
  Info,
  Lock,
  MessageSquare,
  Moon,
  PauseCircle,
  RefreshCw,
  Share2,
  Shield,
  Sun,
  Users,
  WifiOff,
} from "lucide-react";
import { VoteRoomLogo } from "@/components/VoteRoomLogo";
import { ShareModal } from "@/components/ShareModal";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import {
  formatCoarseRelativeTime,
  formatDateTime,
  formatTemplate,
  getDictionary,
  pickLocalized,
  type Locale,
} from "@/lib/i18n";
import type { PublicCandidateDTO, PublicPollSnapshotDTO } from "@/lib/polls";

interface VotingRoomProps {
  initialSnapshot: PublicPollSnapshotDTO | null;
  initialLocale: Locale;
  initialTheme: "dark" | "light";
  productName: string;
  canonicalBaseUrl: string;
  isPreview?: boolean;
}

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function formatCountdown(targetIso: string, nowMs: number, dict: ReturnType<typeof getDictionary>) {
  const diff = Math.max(0, new Date(targetIso).getTime() - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}${dict.poll.days} ${hours}${dict.poll.hours} ${minutes}${dict.poll.minutes}`;
  if (hours > 0) return `${hours}${dict.poll.hours} ${minutes}${dict.poll.minutes} ${seconds}${dict.poll.seconds}`;
  return `${minutes}${dict.poll.minutes} ${String(seconds).padStart(2, "0")}${dict.poll.seconds}`;
}

export function VotingRoom({
  initialSnapshot,
  initialLocale,
  initialTheme,
  productName,
  canonicalBaseUrl,
  isPreview = false,
}: VotingRoomProps) {
  const [snapshot, setSnapshot] = useState<PublicPollSnapshotDTO | null>(initialSnapshot);
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [theme, setTheme] = useState<"dark" | "light">(initialTheme);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [dataUseOpen, setDataUseOpen] = useState(false);

  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [cookiesBlocked, setCookiesBlocked] = useState(false);
  const [sessionSubmittedCandidate, setSessionSubmittedCandidate] =
    useState<PublicCandidateDTO | null>(null);

  const [streamState, setStreamState] = useState<
    "connected" | "reconnecting" | "offline"
  >("connected");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(
    initialSnapshot ? new Date(initialSnapshot.serverNow) : null
  );
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(() =>
    initialSnapshot
      ? new Date(initialSnapshot.serverNow).getTime() - Date.now()
      : 0
  );
  const [tickNowMs, setTickNowMs] = useState<number>(() =>
    initialSnapshot ? new Date(initialSnapshot.serverNow).getTime() : Date.now()
  );

  // Preserve ballot order across live updates so Vote buttons NEVER shift under a finger.
  const lockedOrderIdsRef = useRef<string[]>(
    initialSnapshot ? initialSnapshot.candidates.map((c) => c.id) : []
  );
  const slugRef = useRef<string | null>(initialSnapshot?.poll.slug || null);
  const boundaryRefreshedRef = useRef<string | null>(null);
  const fetchSeqRef = useRef(0);
  const shareBtnRef = useRef<HTMLButtonElement>(null);
  const lastVoteBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    slugRef.current = snapshot?.poll.slug || null;
  }, [snapshot?.poll.slug]);

  const dict = useMemo(() => getDictionary(locale), [locale]);

  // Apply theme & lang attributes immediately on client switches.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "light");
    root.classList.add(theme);
    root.lang = locale;
  }, [theme, locale]);

  // Server-anchored 1s clock tick for accurate countdowns & relative times.
  useEffect(() => {
    const timer = setInterval(() => {
      setTickNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(timer);
  }, [serverOffsetMs]);

  const toggleLanguage = useCallback(() => {
    const next: Locale = locale === "en" ? "hi" : "en";
    setLocale(next);
    fetch("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lang: next }),
    }).catch(() => {});
  }, [locale]);

  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.classList.remove("dark", "light");
    root.classList.add(next);
    setTheme(next);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
    fetch("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: next }),
    }).catch(() => {});
  }, [theme]);

  const refreshSnapshot = useCallback(async () => {
    const slug = slugRef.current;
    if (!slug || isPreview) return;
    const seq = ++fetchSeqRef.current;
    try {
      const res = await fetch(
        `/api/polls/${encodeURIComponent(slug)}/snapshot`,
        { cache: "no-store", credentials: "same-origin" }
      );
      if (!res.ok) return;
      const fresh = (await res.json()) as PublicPollSnapshotDTO;
      // Ignore stale responses that resolved out of order.
      if (seq !== fetchSeqRef.current) return;

      setSnapshot(fresh);
      const sNow = new Date(fresh.serverNow).getTime();
      setServerOffsetMs(sNow - Date.now());
      setTickNowMs(sNow);
      setLastUpdatedAt(new Date());
      if (lockedOrderIdsRef.current.length === 0) {
        lockedOrderIdsRef.current = fresh.candidates.map((c) => c.id);
      }
    } catch {
      setStreamState("reconnecting");
    }
  }, [isPreview]);

  const activePollSlug = snapshot?.poll.slug || null;
  const activeVotingMode = snapshot?.poll.votingMode || null;

  // Initialize & verify persistent browser credential when Device / Browser mode is active.
  useEffect(() => {
    if (!activePollSlug || isPreview || activeVotingMode !== "DEVICE_BROWSER") {
      setCookiesBlocked(false);
      return;
    }
    let active = true;
    fetch(`/api/polls/${encodeURIComponent(activePollSlug)}/device-credential`, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(() =>
        fetch(`/api/polls/${encodeURIComponent(activePollSlug)}/device-credential`, {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
        })
      )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { cookieReady?: boolean } | null) => {
        if (!active || !data) return;
        setCookiesBlocked(data.cookieReady === false);
      })
      .catch(() => {
        // Do not falsely mark cookies blocked on a transient network hiccup.
      });
    return () => {
      active = false;
    };
  }, [activePollSlug, activeVotingMode, isPreview]);

  // Automatically refresh authoritative snapshot once local server-anchored countdown hits zero.
  useEffect(() => {
    if (!snapshot || isPreview) return;
    const { effectiveStatus, startsAt, endsAt, id } = snapshot.poll;
    if (effectiveStatus === "LIVE" && tickNowMs >= new Date(endsAt).getTime()) {
      const key = `${id}:end`;
      if (boundaryRefreshedRef.current !== key) {
        boundaryRefreshedRef.current = key;
        refreshSnapshot();
      }
    } else if (effectiveStatus === "SCHEDULED" && tickNowMs >= new Date(startsAt).getTime()) {
      const key = `${id}:start`;
      if (boundaryRefreshedRef.current !== key) {
        boundaryRefreshedRef.current = key;
        refreshSnapshot();
      }
    }
  }, [snapshot, isPreview, tickNowMs, refreshSnapshot]);

  // Connect to SSE stream with automatic reconnect backoff, tab-focus refresh, and polling fallback.
  useEffect(() => {
    if (!snapshot || isPreview) return;
    const slug = snapshot.poll.slug;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      source = new EventSource(`/api/polls/${encodeURIComponent(slug)}/stream`);

      source.addEventListener("connected", () => {
        attempts = 0;
        setStreamState("connected");
      });

      source.addEventListener("refresh", () => {
        refreshSnapshot();
      });

      source.onerror = () => {
        source?.close();
        source = null;
        if (unmounted) return;
        setStreamState(navigator.onLine ? "reconnecting" : "offline");
        const delay = Math.min(1000 * Math.pow(1.6, attempts), 15_000);
        attempts += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshSnapshot();
      }
    };
    const onOnline = () => {
      setStreamState("reconnecting");
      refreshSnapshot();
      if (!source) connect();
    };
    const onOffline = () => setStreamState("offline");

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    // Light periodic fallback in case an intermediary drops idle SSE connections.
    const pollInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshSnapshot();
      }
    }, 30_000);

    return () => {
      unmounted = true;
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
    // Intentionally depend on slug only so live snapshot updates don't thrash the SSE stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.poll.slug, isPreview]);

  const orderedCandidates = useMemo(() => {
    if (!snapshot) return [];
    const byId = new Map(snapshot.candidates.map((c) => [c.id, c]));
    const locked = lockedOrderIdsRef.current
      .map((id) => byId.get(id))
      .filter((c): c is PublicCandidateDTO => Boolean(c));
    if (locked.length === snapshot.candidates.length) return locked;
    return snapshot.candidates;
  }, [snapshot]);

  const leaderboardCandidates = useMemo(() => {
    if (!snapshot || !snapshot.resultsVisible || !snapshot.results) return [];
    const byId = new Map(snapshot.candidates.map((c) => [c.id, c]));
    return snapshot.results.leaderboardOrder
      .map((id) => byId.get(id))
      .filter((c): c is PublicCandidateDTO => Boolean(c));
  }, [snapshot]);

  const selectedCandidate = useMemo(
    () =>
      snapshot?.candidates.find((c) => c.id === selectedCandidateId) || null,
    [snapshot, selectedCandidateId]
  );

  const canonicalUrl = snapshot
    ? `${canonicalBaseUrl.replace(/\/$/, "")}/p/${snapshot.poll.slug}`
    : canonicalBaseUrl;

  const handleVoteClick = (candidate: PublicCandidateDTO, btnEl: HTMLButtonElement | null) => {
    if (!snapshot || isPreview) return;
    if (snapshot.poll.effectiveStatus !== "LIVE") return;
    if (sessionSubmittedCandidate) return;

    lastVoteBtnRef.current = btnEl;
    setSelectedCandidateId(candidate.id);
    // Fresh high-entropy idempotency key for each deliberate confirmation attempt.
    setIdempotencyKey(generateClientIdempotencyKey());
    setConfirmOpen(true);
  };

  const handleVoteSuccess = (candidate: PublicCandidateDTO) => {
    setSessionSubmittedCandidate(candidate);
    refreshSnapshot();
  };

  // Shared top navigation bar
  const renderNav = (pollTitle?: string) => (
    <header className="sticky top-0 z-30 border-b border-line-subtle bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-ballot items-center justify-between gap-2 px-3 sm:px-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] min-w-0 items-center gap-2 focus-visible:rounded-lg"
          aria-label={productName}
        >
          <VoteRoomLogo name={productName} />
          {snapshot?.poll.effectiveStatus === "LIVE" && !isPreview && (
            <span className="hidden items-center gap-1.5 rounded-full border border-live/35 bg-live/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-live sm:inline-flex">
              <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-live" />
              {dict.brand.liveLabel}
            </span>
          )}
        </Link>

        <nav className="flex items-center gap-1.5 sm:gap-2" aria-label="Primary actions">
          <button
            type="button"
            onClick={toggleLanguage}
            aria-label={locale === "en" ? "Switch language to Hindi" : "Switch language to English"}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-control border border-line-subtle bg-surface px-2.5 text-xs font-semibold text-ink-primary transition hover:border-line-strong hover:bg-surface-elevated sm:px-3"
          >
            <Globe className="h-4 w-4 text-accent" />
            <span>{locale === "en" ? dict.nav.switchToHindi : dict.nav.switchToEnglish}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? dict.nav.lightTheme : dict.nav.darkTheme}
            className="inline-flex h-11 w-11 items-center justify-center rounded-control border border-line-subtle bg-surface text-ink-primary transition hover:border-line-strong hover:bg-surface-elevated"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4 text-accent" />
            ) : (
              <Moon className="h-4 w-4 text-accent" />
            )}
          </button>

          {pollTitle && (
            <button
              ref={shareBtnRef}
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3 text-xs font-semibold text-ink-primary transition hover:border-accent sm:px-3.5"
            >
              <Share2 className="h-4 w-4 text-accent" />
              <span className="hidden sm:inline">{dict.nav.share}</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );

  // Empty / unavailable featured state
  if (!snapshot) {
    return (
      <div className="flex min-h-screen flex-col">
        {renderNav()}
        <main className="mx-auto flex w-full max-w-ballot flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-lg rounded-card border border-line-subtle bg-surface p-8 text-center shadow-card">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <Info className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-xl font-semibold text-ink-primary">
              {dict.poll.noFeaturedTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
              {dict.poll.noFeaturedBody}
            </p>
            <div className="mt-6">
              <Link
                href="/admin/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-strong bg-surface-elevated px-5 text-sm font-medium text-ink-primary transition hover:border-accent"
              >
                {dict.nav.admin}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const { poll } = snapshot;
  const title = pickLocalized(locale, poll.title, poll.titleHi);
  const description = pickLocalized(locale, poll.description, poll.descriptionHi);
  const rulesText = pickLocalized(locale, poll.rules, poll.rulesHi);
  const privacyText = pickLocalized(locale, poll.privacyNotice, poll.privacyNoticeHi);

  const isLive = poll.effectiveStatus === "LIVE";
  const isScheduled = poll.effectiveStatus === "SCHEDULED";
  const isPaused = poll.effectiveStatus === "PAUSED";
  const isClosed = poll.effectiveStatus === "CLOSED" || poll.effectiveStatus === "ARCHIVED";
  const canVoteNow = isLive && !sessionSubmittedCandidate && !isPreview;
  const gridColsClass =
    orderedCandidates.length === 2
      ? "sm:grid-cols-2"
      : orderedCandidates.length === 3
        ? "sm:grid-cols-2 lg:grid-cols-3"
        : "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

  const statusBadgeClasses = isLive
    ? "border-live/35 bg-live/10 text-live"
    : isPaused
      ? "border-warning/35 bg-warning/10 text-warning"
      : isScheduled
        ? "border-accent/35 bg-accent/10 text-accent"
        : "border-line-strong bg-surface-muted text-ink-secondary";

  const leadNames =
    snapshot.results && snapshot.results.leaderIds.length > 0
      ? snapshot.results.leaderIds
          .map((id) => {
            const c = snapshot.candidates.find((x) => x.id === id);
            return c ? pickLocalized(locale, c.name, c.nameHi) : "";
          })
          .filter(Boolean)
      : [];

  return (
    <div className="flex min-h-screen flex-col">
      {isPreview && (
        <div className="bg-warning px-4 py-2 text-center text-xs font-semibold text-slate-950">
          ADMIN DRAFT PREVIEW — Voting is disabled until published.
        </div>
      )}

      {renderNav(title)}

      <main className="mx-auto w-full max-w-ballot flex-1 px-3 py-5 sm:px-6 sm:py-7">
        {/* 2. Compact Poll Header (first screen shows actual question & candidates!) */}
        <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card">
          {poll.bannerKey && (
            <div className="relative h-24 w-full overflow-hidden border-b border-line-subtle sm:h-28">
              <img
                src={`/api/media/${poll.bannerKey}`}
                alt={title}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="p-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusBadgeClasses}`}
                >
                  {isLive && (
                    <span className="h-2 w-2 animate-pulse-live rounded-full bg-live" />
                  )}
                  {isPaused && <PauseCircle className="h-3.5 w-3.5" />}
                  {isClosed && <Lock className="h-3.5 w-3.5" />}
                  <span>{dict.status[poll.effectiveStatus]}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-full border border-line-subtle bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink-secondary">
                  <Shield className="h-3.5 w-3.5 text-accent" />
                  <span>
                    {poll.votingMode === "INVITATION"
                      ? dict.poll.modeInvitation
                      : poll.votingMode === "DEVICE_BROWSER"
                        ? dict.poll.modeDeviceBrowser
                        : dict.poll.modeStrictIp}
                  </span>
                </span>
              </div>

              {/* Connection status pill */}
              {!isPreview && !isClosed && (
                <div
                  className="inline-flex items-center gap-1.5 text-xs text-ink-muted"
                  aria-live="polite"
                >
                  {streamState === "connected" ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-live" />
                      <span>{dict.poll.liveConnected}</span>
                    </>
                  ) : streamState === "offline" ? (
                    <>
                      <WifiOff className="h-3.5 w-3.5 text-warning" />
                      <span className="text-warning">{dict.poll.reconnecting}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-warning" />
                      <span className="text-warning">{dict.poll.reconnecting}</span>
                    </>
                  )}
                  {lastUpdatedAt && (
                    <span className="hidden tabular-nums md:inline">
                      · {dict.poll.lastUpdated}{" "}
                      {formatDateTime(lastUpdatedAt, poll.timezone, locale).split(",").pop()?.trim()}
                    </span>
                  )}
                </div>
              )}
            </div>

            <h1 className="mt-3 text-xl font-bold leading-snug tracking-tight text-ink-primary sm:text-2xl">
              {title}
            </h1>
            {description && (
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-secondary">
                {description}
              </p>
            )}

            {/* Key poll meta strip */}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line-subtle pt-3.5 text-xs text-ink-secondary sm:text-sm">
              <div className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 shrink-0 text-accent" />
                {isScheduled ? (
                  <span>
                    {dict.poll.opensAt}:{" "}
                    <strong className="font-semibold text-ink-primary tabular-nums">
                      {formatDateTime(poll.startsAt, poll.timezone, locale)}
                    </strong>{" "}
                    ({poll.timezone})
                  </span>
                ) : isClosed ? (
                  <span>
                    {dict.poll.closedAt}:{" "}
                    <strong className="font-semibold text-ink-primary tabular-nums">
                      {formatDateTime(poll.closedAt || poll.endsAt, poll.timezone, locale)}
                    </strong>{" "}
                    ({poll.timezone})
                  </span>
                ) : (
                  <span>
                    {dict.poll.closesAt}:{" "}
                    <strong className="font-semibold text-ink-primary tabular-nums">
                      {formatDateTime(poll.endsAt, poll.timezone, locale)}
                    </strong>{" "}
                    ({poll.timezone})
                  </span>
                )}
              </div>

              {(isLive || isScheduled) && (
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-surface-muted px-2.5 py-1 text-xs font-semibold text-ink-primary tabular-nums">
                  <span className="text-ink-muted">
                    {isScheduled ? dict.poll.timeUntilOpen : dict.poll.timeRemaining}:
                  </span>
                  <span className="text-accent">
                    {formatCountdown(isScheduled ? poll.startsAt : poll.endsAt, tickNowMs, dict)}
                  </span>
                </div>
              )}

              {snapshot.resultsVisible && snapshot.results && (
                <div className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4 shrink-0 text-live" />
                  <span className="tabular-nums text-ink-secondary">
                    <strong className="font-semibold text-ink-primary">
                      {snapshot.results.totalVotes.toLocaleString(
                        locale === "hi" ? "hi-IN" : "en-IN"
                      )}
                    </strong>{" "}
                    {snapshot.results.totalVotes === 1
                      ? dict.poll.voteSingular
                      : dict.poll.votePlural}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setRulesOpen((o) => !o)}
                aria-expanded={rulesOpen}
                className="ml-auto inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <Info className="h-3.5 w-3.5" />
                <span>{dict.poll.rulesToggle}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${rulesOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            {rulesOpen && (
              <div className="mt-3 rounded-control border border-line-subtle bg-surface-muted/80 p-3.5 text-xs leading-relaxed text-ink-secondary">
                <p className="font-semibold text-ink-primary">
                  {dict.poll.rulesHeading}
                </p>
                <p className="mt-1">
                  {poll.votingMode === "INVITATION"
                    ? dict.poll.modeInvitationNotice
                    : poll.votingMode === "DEVICE_BROWSER"
                      ? dict.poll.modeDeviceBrowserNotice
                      : dict.poll.modeStrictIpNotice}
                </p>
                {rulesText && <p className="mt-2 whitespace-pre-line">{rulesText}</p>}
                {privacyText && <p className="mt-2 whitespace-pre-line">{privacyText}</p>}
                <p className="mt-2 text-ink-muted">{dict.poll.serverTimeNote}.</p>
              </div>
            )}

            {/* Status notices for non-live states */}
            {cookiesBlocked && poll.votingMode === "DEVICE_BROWSER" && (
              <div
                role="alert"
                className="mt-4 rounded-control border border-warning/45 bg-warning/10 p-3.5 text-sm text-ink-primary"
              >
                {dict.poll.cookiesBlockedWarning}
              </div>
            )}
            {isScheduled && (
              <div className="mt-4 rounded-control border border-accent/30 bg-accent/10 p-3.5 text-sm text-ink-primary">
                <strong className="font-semibold">{dict.poll.scheduledTitle}.</strong>{" "}
                <span className="text-ink-secondary">{dict.poll.scheduledBody}</span>
              </div>
            )}
            {isPaused && (
              <div className="mt-4 rounded-control border border-warning/35 bg-warning/10 p-3.5 text-sm text-ink-primary">
                <strong className="font-semibold">{dict.poll.pausedTitle}.</strong>{" "}
                <span className="text-ink-secondary">{dict.poll.pausedBody}</span>
              </div>
            )}
            {poll.effectiveStatus === "ARCHIVED" && (
              <div className="mt-4 rounded-control border border-line-strong bg-surface-muted p-3.5 text-sm text-ink-primary">
                <strong className="font-semibold">{dict.poll.archivedTitle}.</strong>{" "}
                <span className="text-ink-secondary">{dict.poll.archivedBody}</span>
              </div>
            )}
            {sessionSubmittedCandidate && (
              <div
                role="status"
                className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-live/40 bg-live/10 p-3.5 text-sm"
              >
                <div className="flex items-center gap-2.5 text-ink-primary">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-live" />
                  <span>
                    <strong>{dict.poll.alreadyVotedLabel}:</strong>{" "}
                    {pickLocalized(
                      locale,
                      sessionSubmittedCandidate.name,
                      sessionSubmittedCandidate.nameHi
                    )}
                  </span>
                </div>
                {snapshot.hasValidReceipt && poll.resultVisibility === "AFTER_VOTING" && (
                  <span className="text-xs font-medium text-live">
                    {dict.results.afterVotingUnlocked}
                  </span>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 3. Candidate Choices (ballot order strictly stable during live updates!) */}
        <section
          aria-labelledby="vr-candidates-heading"
          className="mt-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
            <h2
              id="vr-candidates-heading"
              className="text-base font-semibold text-ink-primary sm:text-lg"
            >
              {dict.poll.candidatesHeading}
            </h2>
            <p className="text-xs text-ink-muted">
              {poll.shuffleCandidates
                ? dict.poll.shuffledNote
                : dict.poll.ballotOrderNote}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="vr-candidates-heading"
            className={`mt-3 grid grid-cols-1 gap-3 sm:gap-4 ${gridColsClass}`}
          >
            {orderedCandidates.map((candidate) => {
              const name = pickLocalized(locale, candidate.name, candidate.nameHi);
              const bio = pickLocalized(locale, candidate.bio, candidate.bioHi);
              const isSelected = sessionSubmittedCandidate?.id === candidate.id;
              const isWinner = Boolean(candidate.isWinner);
              const voteBtnLabel = formatTemplate(dict.poll.voteButton, { name });

              return (
                <article
                  key={candidate.id}
                  className={`flex flex-col overflow-hidden rounded-card border bg-surface transition-colors ${
                    isSelected
                      ? "border-live/60 ring-1 ring-live/30"
                      : isWinner && isClosed
                        ? "border-accent/55 ring-1 ring-accent/25"
                        : "border-line-subtle hover:border-line-strong"
                  }`}
                >
                  {/* Responsive layout: compact row on narrow phones, equal-aspect card on tablet/desktop */}
                  <div className="flex flex-1 flex-row items-stretch sm:flex-col">
                    <div className="relative h-28 w-24 shrink-0 overflow-hidden bg-surface-muted sm:aspect-[16/10] sm:h-auto sm:max-h-[260px] sm:w-full">
                      {candidate.photoKey ? (
                        <img
                          src={`/api/media/${candidate.photoKey}`}
                          alt={name}
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${candidate.photoFocalX}% ${candidate.photoFocalY}%`,
                          }}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-surface-elevated to-surface-muted text-2xl font-bold text-accent">
                          {name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      {isWinner && isClosed && (
                        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-ink shadow">
                          <Award className="h-3 w-3" />
                          {snapshot.results?.isTieForLead
                            ? dict.results.tiedBadge
                            : dict.results.winnerLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between p-3.5 sm:p-4">
                      <div>
                        <h3 className="break-words text-base font-semibold leading-snug text-ink-primary">
                          {name}
                        </h3>
                        {bio && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary sm:text-[13px]">
                            {bio}
                          </p>
                        )}
                      </div>

                      {snapshot.resultsVisible &&
                        candidate.votes !== undefined &&
                        candidate.percentageLabel && (
                          <div className="mt-3">
                            <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                              <span className="font-semibold text-ink-primary">
                                {candidate.votes.toLocaleString(
                                  locale === "hi" ? "hi-IN" : "en-IN"
                                )}{" "}
                                {candidate.votes === 1
                                  ? dict.poll.voteSingular
                                  : dict.poll.votePlural}
                              </span>
                              <span className="font-semibold text-accent">
                                {candidate.percentageLabel}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bar-track)]">
                              <div
                                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                                  isWinner || candidate.isLeader ? "bg-live" : "bg-accent"
                                }`}
                                style={{
                                  width: `${Math.max(0, Math.min(100, candidate.percentage || 0))}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Action button stays pinned at bottom with stable 44px touch target */}
                  <div className="border-t border-line-subtle p-3 sm:px-4 sm:py-3">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={voteBtnLabel}
                      disabled={!canVoteNow}
                      onClick={(e) => handleVoteClick(candidate, e.currentTarget)}
                      onKeyDown={(e) => {
                        if (
                          e.key !== "ArrowRight" &&
                          e.key !== "ArrowDown" &&
                          e.key !== "ArrowLeft" &&
                          e.key !== "ArrowUp"
                        ) {
                          return;
                        }
                        const radios = Array.from(
                          e.currentTarget
                            .closest('[role="radiogroup"]')
                            ?.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not([disabled])') || []
                        );
                        if (radios.length < 2) return;
                        const idx = radios.indexOf(e.currentTarget);
                        if (idx === -1) return;
                        e.preventDefault();
                        const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
                        const next = radios[(idx + step + radios.length) % radios.length];
                        next?.focus();
                      }}
                      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control px-3 text-sm font-semibold transition ${
                        isSelected
                          ? "bg-live/15 text-live border border-live/40 cursor-default"
                          : canVoteNow
                            ? "bg-accent text-accent-ink hover:bg-accent-hover active:scale-[0.99]"
                            : "border border-line-subtle bg-surface-muted text-ink-muted cursor-not-allowed"
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-4 w-4 shrink-0" />
                          <span className="truncate">{dict.poll.selectedLabel}</span>
                        </>
                      ) : (
                        <span className="break-words text-center leading-tight">
                          {isClosed ? dict.status.CLOSED : voteBtnLabel}
                        </span>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 6 & 7. Results Leaderboard + Latest 20 Activity side-by-side on desktop */}
        <div className="mt-7 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Results / Leaderboard */}
          <section
            aria-labelledby="vr-results-heading"
            className="rounded-card border border-line-subtle bg-surface p-4 shadow-card sm:p-6 lg:col-span-7"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2
                  id="vr-results-heading"
                  className="text-base font-semibold text-ink-primary sm:text-lg"
                >
                  {dict.results.leaderboardHeading}
                </h2>
                {snapshot.resultsVisible && snapshot.results && (
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {!snapshot.results.hasVotes
                      ? dict.results.noLeaderYet
                      : isClosed
                        ? snapshot.results.isTieForLead
                          ? `${dict.results.jointWinnersLabel}: ${leadNames.join(" & ")}`
                          : `${dict.results.winnerLabel}: ${leadNames[0]}`
                        : snapshot.results.isTieForLead
                          ? dict.results.tiedForLead
                          : formatTemplate(dict.results.leadMargin, {
                              count: snapshot.results.leadMargin,
                            })}
                  </p>
                )}
              </div>

              {snapshot.resultsVisible && snapshot.results && (
                <div className="rounded-control border border-line-subtle bg-surface-muted px-3 py-1.5 text-right tabular-nums">
                  <div className="text-[11px] text-ink-muted">
                    {dict.results.totalAccepted}
                  </div>
                  <div className="text-base font-bold text-ink-primary">
                    {snapshot.results.totalVotes.toLocaleString(
                      locale === "hi" ? "hi-IN" : "en-IN"
                    )}
                  </div>
                </div>
              )}
            </div>

            {!snapshot.resultsVisible ? (
              <div className="mt-5 rounded-control border border-line-subtle bg-surface-muted p-5 text-center">
                <EyeOff className="mx-auto h-7 w-7 text-accent" />
                <h3 className="mt-3 text-sm font-semibold text-ink-primary">
                  {snapshot.resultsHiddenReason === "AFTER_VOTING"
                    ? dict.results.hiddenAfterVotingTitle
                    : dict.results.hiddenAfterCloseTitle}
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-secondary">
                  {snapshot.resultsHiddenReason === "AFTER_VOTING"
                    ? dict.results.hiddenAfterVotingBody
                    : dict.results.hiddenAfterCloseBody}
                </p>
                {snapshot.resultsHiddenReason === "AFTER_VOTING" && (
                  <p className="mx-auto mt-2 max-w-md text-[11px] leading-relaxed text-ink-muted">
                    {dict.results.hiddenAfterVotingLostReceipt}
                  </p>
                )}
              </div>
            ) : (
              <>
                {isClosed && snapshot.results?.hasVotes && (
                  <div className="mt-4 flex items-center gap-3 rounded-control border border-accent/40 bg-accent/10 p-3.5">
                    <Award className="h-6 w-6 shrink-0 text-accent" />
                    <div className="min-w-0 text-sm">
                      <span className="font-semibold text-accent">
                        {snapshot.results.isTieForLead
                          ? dict.results.jointWinnersLabel
                          : dict.results.winnerLabel}
                        :{" "}
                      </span>
                      <span className="font-semibold text-ink-primary">
                        {leadNames.join(" & ")}
                      </span>
                    </div>
                  </div>
                )}

                {snapshot.results && !snapshot.results.hasVotes && (
                  <p className="mt-3 rounded-control border border-line-subtle bg-surface-muted px-3.5 py-2.5 text-xs text-ink-secondary">
                    {dict.results.noVotesYet}
                  </p>
                )}

                <ol className="mt-4 space-y-3">
                  {leaderboardCandidates.map((c) => {
                    const name = pickLocalized(locale, c.name, c.nameHi);
                    return (
                      <li
                        key={c.id}
                        className="rounded-control border border-line-subtle bg-surface-muted/60 p-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              aria-label={`${dict.results.rankLabel} ${c.rank || "-"}`}
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${
                                c.rank === 1 && snapshot.results?.hasVotes
                                  ? "bg-accent text-accent-ink"
                                  : "bg-surface text-ink-secondary border border-line-subtle"
                              }`}
                            >
                              {c.rank ? `#${c.rank}` : "—"}
                            </span>
                            {c.photoKey ? (
                              <img
                                src={`/api/media/${c.photoKey}`}
                                alt=""
                                className="h-8 w-8 shrink-0 rounded-lg object-cover"
                                style={{
                                  objectPosition: `${c.photoFocalX}% ${c.photoFocalY}%`,
                                }}
                              />
                            ) : null}
                            <div className="min-w-0">
                              <p className="break-words text-sm font-medium text-ink-primary">
                                {name}
                              </p>
                              {c.isTied && (
                                <span className="inline-block rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                                  {dict.results.tiedBadge}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-sm font-bold text-ink-primary">
                              {c.percentageLabel}
                            </div>
                            <div className="text-[11px] text-ink-muted">
                              {(c.votes ?? 0).toLocaleString(
                                locale === "hi" ? "hi-IN" : "en-IN"
                              )}{" "}
                              {c.votes === 1
                                ? dict.poll.voteSingular
                                : dict.poll.votePlural}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bar-track)]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                              c.rank === 1 && snapshot.results?.hasVotes
                                ? "bg-live"
                                : "bg-accent"
                            }`}
                            style={{
                              width: `${Math.max(0, Math.min(100, c.percentage || 0))}%`,
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {snapshot.results?.hasRoundingDifference && (
                  <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
                    {dict.results.roundingNote} ({dict.results.roundingSumLabel}:{" "}
                    <span className="tabular-nums">
                      {snapshot.results.percentageSum.toFixed(1)}%
                    </span>
                    )
                  </p>
                )}
              </>
            )}
          </section>

          {/* Latest 20 Activity Feed */}
          <section
            aria-labelledby="vr-activity-heading"
            className="rounded-card border border-line-subtle bg-surface p-4 shadow-card sm:p-6 lg:col-span-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2
                  id="vr-activity-heading"
                  className="flex items-center gap-2 text-base font-semibold text-ink-primary sm:text-lg"
                >
                  <Activity className="h-4 w-4 text-live" />
                  <span>
                    {poll.activityMode === "DELAYED_GROUPED"
                      ? dict.activity.delayedTitle
                      : dict.activity.heading}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {poll.activityMode === "DELAYED_GROUPED"
                    ? dict.activity.delayedBody
                    : poll.activityMode === "OFF"
                      ? dict.activity.disabledBody
                      : dict.activity.subtitle}
                </p>
              </div>
              {!isPreview && (
                <button
                  type="button"
                  onClick={refreshSnapshot}
                  aria-label={dict.poll.refreshNow}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line-subtle text-ink-secondary transition hover:border-accent hover:text-ink-primary"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!snapshot.resultsVisible ? (
              <div className="mt-4 rounded-control border border-line-subtle bg-surface-muted p-4 text-xs text-ink-secondary">
                {dict.activity.hiddenWithResults}
              </div>
            ) : poll.activityMode === "OFF" ? (
              <div className="mt-4 rounded-control border border-line-subtle bg-surface-muted p-4 text-xs text-ink-secondary">
                {dict.activity.disabledTitle}. {dict.activity.disabledBody}
              </div>
            ) : poll.activityMode === "DELAYED_GROUPED" ? (
              snapshot.activity.delayedGroups.length === 0 ? (
                <div className="mt-4 rounded-control border border-line-subtle bg-surface-muted p-4 text-center text-xs text-ink-muted">
                  {dict.activity.emptyTitle}
                </div>
              ) : (
                <ul className="mt-4 space-y-2">
                  {snapshot.activity.delayedGroups.map((g) => (
                    <li
                      key={g.windowStart}
                      className="flex items-center justify-between gap-3 rounded-control border border-line-subtle bg-surface-muted/60 px-3 py-2.5 text-xs"
                    >
                      <span className="tabular-nums text-ink-secondary">
                        {formatDateTime(g.windowStart, poll.timezone, locale)}
                      </span>
                      <span className="font-semibold text-ink-primary tabular-nums">
                        {g.count} {dict.activity.groupedWindowLabel}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            ) : snapshot.activity.items.length === 0 ? (
              <div className="mt-4 rounded-control border border-line-subtle bg-surface-muted p-5 text-center">
                <p className="text-sm font-medium text-ink-primary">
                  {dict.activity.emptyTitle}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {dict.activity.emptyBody}
                </p>
              </div>
            ) : (
              <ul className="mt-4 max-h-[460px] space-y-2 overflow-y-auto pr-1">
                {snapshot.activity.items.map((item) => {
                  const name = pickLocalized(
                    locale,
                    item.candidateName,
                    item.candidateNameHi
                  );
                  return (
                    <li
                      key={item.displayKey}
                      className="flex animate-feed-in items-center justify-between gap-3 rounded-control border border-line-subtle bg-surface-muted/60 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {item.candidatePhotoKey ? (
                          <img
                            src={`/api/media/${item.candidatePhotoKey}`}
                            alt=""
                            className="h-8 w-8 shrink-0 rounded-lg border border-line-subtle object-cover"
                            style={{
                              objectPosition: `${item.photoFocalX}% ${item.photoFocalY}%`,
                            }}
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface text-xs font-bold text-accent">
                            {name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <span className="truncate text-sm font-medium text-ink-primary">
                          {name}
                        </span>
                      </div>
                      <span className="shrink-0 text-[11px] text-ink-muted">
                        {formatCoarseRelativeTime(
                          item.coarseBucket,
                          new Date(tickNowMs),
                          dict
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Approved public opinions (independent from ballots, only when opted-in + approved) */}
        {poll.opinionMode === "MODERATED_PUBLIC" &&
          snapshot.publicOpinions.length > 0 && (
            <section
              aria-labelledby="vr-opinions-heading"
              className="mt-7 rounded-card border border-line-subtle bg-surface p-4 shadow-card sm:p-6"
            >
              <h2
                id="vr-opinions-heading"
                className="flex items-center gap-2 text-base font-semibold text-ink-primary sm:text-lg"
              >
                <MessageSquare className="h-4 w-4 text-accent" />
                <span>{dict.opinions.publicHeading}</span>
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                {dict.opinions.publicSubtitle}
              </p>

              <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {snapshot.publicOpinions.map((note) => (
                  <li
                    key={note.id}
                    className="rounded-control border border-line-subtle bg-surface-muted/60 p-3.5"
                  >
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-primary">
                      {note.body}
                    </p>
                    <p className="mt-2 text-[11px] text-ink-muted">
                      {dict.opinions.anonymousLabel} ·{" "}
                      {formatCoarseRelativeTime(
                        note.timeBucket,
                        new Date(tickNowMs),
                        dict
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
      </main>

      {/* 8. Footer */}
      <footer className="mt-10 border-t border-line-subtle bg-surface-muted/50">
        <div className="mx-auto max-w-ballot px-4 py-6 sm:px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-2xl text-xs leading-relaxed text-ink-muted">
              <p>{dict.footer.disclaimer}</p>
              <p className="mt-1">
                {dict.poll.timezoneLabel}:{" "}
                <span className="font-medium text-ink-secondary">{poll.timezone}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setRulesOpen(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="min-h-[36px] text-ink-secondary hover:text-accent hover:underline"
              >
                {dict.footer.rules}
              </button>
              <button
                type="button"
                onClick={() => setDataUseOpen((v) => !v)}
                className="min-h-[36px] text-ink-secondary hover:text-accent hover:underline"
              >
                {dict.footer.dataUse}
              </button>
              {poll.contactEmail && (
                <a
                  href={`mailto:${poll.contactEmail}`}
                  className="inline-flex min-h-[36px] items-center text-ink-secondary hover:text-accent hover:underline"
                >
                  {dict.footer.contact}
                </a>
              )}
              <Link
                href="/admin/login"
                className="inline-flex min-h-[36px] items-center text-ink-muted hover:text-accent hover:underline"
              >
                {dict.nav.admin}
              </Link>
            </div>
          </div>

          {dataUseOpen && (
            <div className="mt-4 rounded-control border border-line-subtle bg-surface p-3.5 text-xs leading-relaxed text-ink-secondary">
              {dict.footer.dataUseBody}
            </div>
          )}
        </div>
      </footer>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        canonicalUrl={canonicalUrl}
        pollTitle={title}
        dict={dict}
        returnFocusRef={shareBtnRef}
      />

      <ConfirmationDialog
        open={confirmOpen}
        candidate={selectedCandidate}
        snapshot={snapshot}
        locale={locale}
        dict={dict}
        theme={theme}
        idempotencyKey={idempotencyKey}
        cookiesBlocked={cookiesBlocked && poll.votingMode === "DEVICE_BROWSER"}
        onCancel={() => {
          setConfirmOpen(false);
          setSelectedCandidateId(null);
        }}
        onChangeChoice={() => {
          setConfirmOpen(false);
          setSelectedCandidateId(null);
        }}
        onSuccess={handleVoteSuccess}
        returnFocusRef={lastVoteBtnRef}
      />
    </div>
  );
}
