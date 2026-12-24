"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { isDemoPollSlug } from "@/lib/config";
import { formatDateTime } from "@/lib/i18n";
import { slugify } from "@/lib/validation";
import {
  VotingModeSelector,
  type VotingModeValue,
} from "@/components/admin/VotingModeSelector";

interface PollListItem {
  id: string;
  slug: string;
  title: string;
  status: string;
  effectiveStatus: string;
  votingMode: string;
  resultVisibility: string;
  activityMode: string;
  opinionMode: string;
  isFeatured: boolean;
  startsAt: string;
  endsAt: string;
  timezone: string;
  candidateCount: number;
  totalVotes: number;
  pendingOpinions: number;
  invitationCount: number;
  metrics: Record<string, number>;
}

interface PollDetailResponse {
  poll: PollListItem & {
    candidates: Array<{
      id: string;
      name: string;
      votes: number;
      percentageLabel: string;
      rank: number;
      isTied: boolean;
      isWinner: boolean;
    }>;
  };
  hourlyTrend: Array<{ hourBucket: string; count: number }>;
  opinionsSummary: { pending: number; active: number };
  invitationsSummary: {
    total: number;
    available: number;
    redeemed: number;
    revoked: number;
    expired: number;
  };
  metrics: Record<string, number>;
}

function defaultDateTimeLocal(offsetHours: number): string {
  const d = new Date(Date.now() + offsetHours * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminDashboard({
  initialPolls,
  initialShowDemoPolls,
}: {
  initialPolls: PollListItem[];
  initialShowDemoPolls: boolean;
}) {
  const router = useRouter();
  const [polls, setPolls] = useState<PollListItem[]>(initialPolls);
  const [showDemoPolls, setShowDemoPolls] = useState<boolean>(initialShowDemoPolls);
  const [savingDemoToggle, setSavingDemoToggle] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>(initialPolls[0]?.id || "");
  const [detail, setDetail] = useState<PollDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newMode, setNewMode] = useState<VotingModeValue>("STRICT_IP");
  const [newVisibility, setNewVisibility] = useState<"LIVE" | "AFTER_VOTING" | "AFTER_CLOSE">("LIVE");
  const [newStart, setNewStart] = useState(defaultDateTimeLocal(0));
  const [newEnd, setNewEnd] = useState(defaultDateTimeLocal(48));
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    title: string;
    status: string;
    votes: number;
  } | null>(null);
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refreshPolls = async (preferredId?: string) => {
    const res = await fetch("/api/admin/polls", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setPolls(data.polls || []);
    const target = preferredId || selectedId || data.polls?.[0]?.id || "";
    if (target) setSelectedId(target);
  };

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoadingDetail(true);
    fetch(`/api/admin/polls/${selectedId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active) setDetail(d);
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const slug = (newSlug.trim() || slugify(newTitle)).toLowerCase();
      const res = await fetch("/api/admin/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          slug,
          votingMode: newMode,
          resultVisibility: newVisibility,
          activityMode: newVisibility === "AFTER_CLOSE" ? "OFF" : "LIVE_20",
          opinionMode: "ADMIN_ONLY",
          startsAt: new Date(newStart).toISOString(),
          endsAt: new Date(newEnd).toISOString(),
          timezone: "Asia/Kolkata",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(
          data.error === "SLUG_ALREADY_EXISTS"
            ? "That URL slug is already in use. Choose a different one."
            : data.issues?.[0]?.message || data.error || "Could not create poll."
        );
        return;
      }
      setCreateOpen(false);
      setNewTitle("");
      setNewSlug("");
      router.push(`/admin/polls/${data.poll.id}`);
    } finally {
      setCreating(false);
    }
  };

  const handleQuickDuplicate = async (pollId: string) => {
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicate" }),
      });
      const data = await res.json();
      if (res.ok && data.poll?.id) {
        router.push(`/admin/polls/${data.poll.id}`);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleDemoPolls = async () => {
    const next = !showDemoPolls;
    setSavingDemoToggle(true);
    setDemoNotice(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showDemoPolls: next }),
      });
      if (!res.ok) {
        setDemoNotice("Could not update demo visibility setting.");
        return;
      }
      setShowDemoPolls(next);
      setDemoNotice(
        next
          ? "Demo polls are now VISIBLE publicly (ON)."
          : "Demo polls are now HIDDEN publicly (OFF). No votes or polls were deleted."
      );
      setTimeout(() => setDemoNotice(null), 4000);
    } finally {
      setSavingDemoToggle(false);
    }
  };

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCreateOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createOpen]);

  const handleDeletePoll = async () => {
    if (!deleteTarget) return;
    setActionBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/admin/polls/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmDelete: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.message || data.error || "Could not delete poll.");
        return;
      }
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      setDeleteAck(false);
      setDemoNotice("Poll permanently deleted.");
      setTimeout(() => setDemoNotice(null), 4000);
      const nextPolls = polls.filter((p) => p.id !== deletedId);
      setPolls(nextPolls);
      if (selectedId === deletedId) {
        setSelectedId(nextPolls[0]?.id || "");
        setDetail(null);
      }
    } finally {
      setActionBusy(false);
    }
  };

  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDeleteTarget(null);
        setDeleteAck(false);
        setDeleteError(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteTarget]);

  const visiblePolls = showArchived
    ? polls
    : polls.filter((p) => p.status !== "ARCHIVED");

  const maxHourCount = detail
    ? Math.max(1, ...detail.hourlyTrend.map((h) => h.count))
    : 1;

  const duplicateAttempts = detail
    ? (detail.metrics.DUPLICATE_IP || 0) +
      (detail.metrics.DUPLICATE_DEVICE || 0) +
      (detail.metrics.DUPLICATE_INVITATION || 0)
    : 0;
  const rateLimitedAttempts = detail ? detail.metrics.RATE_LIMITED || 0 : 0;
  const suspiciousBursts = detail ? detail.metrics.SUSPICIOUS_BURST || 0 : 0;
  const cookieBlockedAttempts = detail
    ? detail.metrics.MISSING_DEVICE_CREDENTIAL || 0
    : 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-primary">
            Poll Overview
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Real accepted ballots, measured attempt limits, and full lifecycle controls. Zero simulated stats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={showDemoPolls}
            disabled={savingDemoToggle}
            onClick={handleToggleDemoPolls}
            className={`inline-flex min-h-[42px] items-center gap-2.5 rounded-control border px-3.5 text-xs font-semibold transition disabled:opacity-60 ${
              showDemoPolls
                ? "border-live/45 bg-live/10 text-ink-primary hover:bg-live/15"
                : "border-line-strong bg-surface text-ink-secondary hover:border-accent hover:text-ink-primary"
            }`}
          >
            <span>Demo polls:</span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                showDemoPolls ? "bg-live" : "bg-line-strong"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                  showDemoPolls ? "translate-x-[18px]" : "translate-x-1"
                }`}
              />
            </span>
            <span className={showDemoPolls ? "text-live" : "text-ink-muted"}>
              {showDemoPolls ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => refreshPolls()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary transition hover:border-accent hover:text-ink-primary"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-control bg-accent px-4 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" />
            New Poll
          </button>
        </div>
      </div>

      {demoNotice && (
        <div
          role="status"
          className="rounded-control border border-accent/35 bg-accent/10 px-4 py-2.5 text-xs font-medium text-ink-primary"
        >
          {demoNotice}
        </div>
      )}

      {/* Poll selector strip */}
      {polls.length === 0 ? (
        <div className="rounded-card border border-line-subtle bg-surface p-10 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-accent" />
          <h2 className="mt-3 text-lg font-semibold text-ink-primary">
            No polls yet
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Create your first draft poll, upload candidate photos, preview, and publish when ready.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink"
          >
            <Plus className="h-4 w-4" />
            Create first poll
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left column: Poll list selector */}
          <div className="space-y-2.5 lg:col-span-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Your Polls ({visiblePolls.length})
              </h2>
              {polls.some((p) => p.status === "ARCHIVED") && (
                <button
                  type="button"
                  onClick={() => setShowArchived((v) => !v)}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  {showArchived ? "Hide archived" : "Show archived"}
                </button>
              )}
            </div>
            {visiblePolls.map((p) => {
              const selected = p.id === selectedId;
              const isLive = p.effectiveStatus === "LIVE";
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full rounded-card border p-3.5 text-left transition ${
                    selected
                      ? "border-accent bg-surface-elevated ring-1 ring-accent/25"
                      : "border-line-subtle bg-surface hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        isLive
                          ? "border-live/40 bg-live/10 text-live"
                          : p.effectiveStatus === "PAUSED"
                            ? "border-warning/40 bg-warning/10 text-warning"
                            : p.effectiveStatus === "DRAFT"
                              ? "border-accent/40 bg-accent/10 text-accent"
                              : "border-line-strong bg-surface-muted text-ink-muted"
                      }`}
                    >
                      {isLive && (
                        <span className="h-1.5 w-1.5 rounded-full bg-live" />
                      )}
                      {p.effectiveStatus}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isDemoPollSlug(p.slug) && (
                        <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warning">
                          Demo
                        </span>
                      )}
                      {p.isFeatured && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-warning">
                          <Star className="h-3 w-3 fill-warning" />
                          Featured
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm font-semibold text-ink-primary">
                    {p.title}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-ink-muted">
                    <span>
                      {p.totalVotes} {p.totalVotes === 1 ? "vote" : "votes"}
                    </span>
                    <span>
                      {p.candidateCount} {p.candidateCount === 1 ? "candidate" : "candidates"}
                    </span>
                    {p.pendingOpinions > 0 && (
                      <span className="text-warning">
                        {p.pendingOpinions}{" "}
                        {p.pendingOpinions === 1 ? "pending note" : "pending notes"}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right column: Selected poll metrics, trend chart, and quick actions */}
          <div className="space-y-4 lg:col-span-8">
            {loadingDetail && !detail ? (
              <div className="flex h-64 items-center justify-center rounded-card border border-line-subtle bg-surface">
                <Loader2 className="h-6 w-6 animate-spin text-accent" />
              </div>
            ) : detail ? (
              <>
                <div className="rounded-card border border-line-subtle bg-surface p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <code className="rounded bg-surface-muted px-2 py-0.5 text-accent">
                          /p/{detail.poll.slug}
                        </code>
                        <span>·</span>
                        <span>
                          {detail.poll.votingMode === "INVITATION"
                            ? "Verified (single-use invite)"
                            : detail.poll.votingMode === "DEVICE_BROWSER"
                              ? "Device / Browser (best effort)"
                              : "Strict IP (1/network)"}
                        </span>
                        <span>·</span>
                        <span>Closes {formatDateTime(detail.poll.endsAt, detail.poll.timezone, "en")} ({detail.poll.timezone})</span>
                      </div>
                      <h2 className="mt-2 text-xl font-bold text-ink-primary">
                        {detail.poll.title}
                      </h2>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href={`/admin/polls/${detail.poll.id}`}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                    >
                      Manage Poll
                    </Link>
                    <Link
                      href={`/admin/polls/${detail.poll.id}/preview`}
                      target="_blank"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </Link>
                    {detail.poll.status !== "DRAFT" && (
                      <Link
                        href={`/p/${detail.poll.slug}`}
                        target="_blank"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Live Page
                      </Link>
                    )}
                    <Link
                      href={`/admin/polls/${detail.poll.id}/report`}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Final Report
                    </Link>
                    <a
                      href={`/api/admin/polls/${detail.poll.id}/export`}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV Export
                    </a>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleQuickDuplicate(detail.poll.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary disabled:opacity-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Duplicate
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setDeleteAck(false);
                        setDeleteError(null);
                        setDeleteTarget({
                          id: detail.poll.id,
                          title: detail.poll.title,
                          status: detail.poll.status,
                          votes: detail.poll.candidates.reduce((s, c) => s + c.votes, 0),
                        });
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-danger/40 bg-danger/10 px-3.5 text-xs font-medium text-danger hover:bg-danger/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>

                {/* Real measured stats cards (attempts clearly separated from accepted votes!) */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <StatCard
                    label="Accepted votes"
                    value={detail.poll.candidates.reduce((s, c) => s + c.votes, 0)}
                    icon={<CheckCircle2 className="h-4 w-4 text-live" />}
                    highlight="live"
                  />
                  <StatCard
                    label="Candidates"
                    value={detail.poll.candidates.length}
                    icon={<Users className="h-4 w-4 text-accent" />}
                  />
                  <StatCard
                    label="Pending opinions"
                    value={detail.opinionsSummary.pending}
                    icon={<MessageSquare className="h-4 w-4 text-warning" />}
                  />
                  <StatCard
                    label="Duplicate attempts"
                    value={duplicateAttempts}
                    subLabel="Not counted"
                    icon={<ShieldAlert className="h-4 w-4 text-danger" />}
                  />
                  <StatCard
                    label="Rate-limited"
                    value={rateLimitedAttempts}
                    subLabel="Not counted"
                    icon={<AlertTriangle className="h-4 w-4 text-warning" />}
                  />
                  <StatCard
                    label={
                      detail.poll.votingMode === "DEVICE_BROWSER"
                        ? "Risk / cookie flags"
                        : "Cookie blocked"
                    }
                    value={suspiciousBursts + cookieBlockedAttempts}
                    subLabel={
                      suspiciousBursts > 0
                        ? `${suspiciousBursts} burst flagged`
                        : "Monitoring only"
                    }
                    icon={<ShieldAlert className="h-4 w-4 text-accent" />}
                  />
                </div>

                {/* Hourly accepted vote trend chart */}
                <div className="rounded-card border border-line-subtle bg-surface p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink-primary">
                      Accepted votes by hour (UTC buckets)
                    </h3>
                    <span className="text-[11px] text-ink-muted">
                      Measured server ballots only
                    </span>
                  </div>
                  {detail.hourlyTrend.length === 0 ? (
                    <div className="mt-4 rounded-control border border-line-subtle bg-surface-muted p-6 text-center text-xs text-ink-muted">
                      No accepted votes recorded yet — hourly bars will appear after the first vote.
                    </div>
                  ) : (
                    <div className="mt-4 flex h-44 items-end gap-3 overflow-x-auto pb-2">
                      {detail.hourlyTrend.map((bucket) => {
                        const barPx = Math.max(
                          12,
                          Math.round((bucket.count / maxHourCount) * 112)
                        );
                        return (
                          <div
                            key={bucket.hourBucket}
                            className="flex h-full min-w-[48px] flex-1 flex-col items-center justify-end gap-1.5"
                          >
                            <span className="text-xs font-semibold tabular-nums text-ink-primary">
                              {bucket.count}
                            </span>
                            <div
                              className="w-full max-w-[42px] rounded-t-lg bg-accent transition-all"
                              style={{ height: `${barPx}px` }}
                              title={`${bucket.count} votes at ${formatDateTime(bucket.hourBucket, detail.poll.timezone, "en")}`}
                            />
                            <span className="whitespace-nowrap text-[10px] tabular-nums text-ink-muted">
                              {new Date(bucket.hourBucket).toLocaleTimeString("en-IN", {
                                timeZone: detail.poll.timezone,
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              })}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Candidate standings snapshot */}
                <div className="rounded-card border border-line-subtle bg-surface p-5">
                  <h3 className="text-sm font-semibold text-ink-primary">
                    Candidate standings
                  </h3>
                  {detail.poll.candidates.length === 0 ? (
                    <p className="mt-3 text-xs text-ink-muted">
                      No candidates added yet. Open Manage Poll to add candidates.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {detail.poll.candidates.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-3 rounded-control border border-line-subtle bg-surface-muted/60 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="font-mono text-ink-muted tabular-nums">
                              {c.rank ? `#${c.rank}` : "—"}
                            </span>
                            <span className="truncate font-semibold text-ink-primary">
                              {c.name}
                            </span>
                            {c.isWinner && (
                              <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                                Winner
                              </span>
                            )}
                            {c.isTied && (
                              <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                Tied
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-semibold tabular-nums text-ink-primary">
                            {c.votes} ({c.percentageLabel})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Create New Poll Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-poll-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <form
            onSubmit={handleCreatePoll}
            className="max-h-[92dvh] w-full max-w-3xl animate-modal-in overflow-y-auto rounded-sheet border border-line-strong bg-surface p-6 shadow-sheet"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 id="create-poll-title" className="text-lg font-bold text-ink-primary">
                  Create draft poll
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Add candidates and upload photos next before publishing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-control border border-line-subtle text-ink-secondary hover:text-ink-primary"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-ink-secondary">
                  Poll question / title
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => {
                    setNewTitle(e.target.value);
                    if (!newSlug) setNewSlug(slugify(e.target.value));
                  }}
                  placeholder="Best design for the club jersey?"
                  className="mt-1 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary">
                  Share URL slug
                </label>
                <input
                  type="text"
                  required
                  value={newSlug}
                  onChange={(e) => setNewSlug(slugify(e.target.value))}
                  placeholder="club-jersey-design-2026"
                  className="mt-1 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 font-mono text-xs text-ink-primary"
                />
              </div>

              <div className="rounded-card border border-line-subtle bg-surface-muted/40 p-3.5">
                <VotingModeSelector
                  value={newMode}
                  onChange={setNewMode}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary">
                  Result visibility
                </label>
                <select
                  value={newVisibility}
                  onChange={(e) =>
                    setNewVisibility(
                      e.target.value as "LIVE" | "AFTER_VOTING" | "AFTER_CLOSE"
                    )
                  }
                  className="mt-1 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 text-xs text-ink-primary"
                >
                  <option value="LIVE">Live for everyone</option>
                  <option value="AFTER_VOTING">After voting (receipt-locked)</option>
                  <option value="AFTER_CLOSE">After poll closes</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Opens at (local time)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 text-xs text-ink-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Closes at (local time)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={newEnd}
                    onChange={(e) => setNewEnd(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 text-xs text-ink-primary"
                  />
                </div>
              </div>

              {createError && (
                <p className="rounded-control border border-danger/45 bg-danger/10 p-2.5 text-xs text-ink-primary">
                  {createError}
                </p>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-[42px] rounded-control border border-line-strong px-4 text-xs font-medium text-ink-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-control bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Create draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Delete Poll confirmation modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDeleteTarget(null);
              setDeleteAck(false);
              setDeleteError(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-sheet border border-danger/45 bg-surface p-6 shadow-sheet">
            <h2 className="text-lg font-bold text-ink-primary">
              Delete &ldquo;{deleteTarget.title}&rdquo;?
            </h2>
            {deleteTarget.votes > 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                This poll has <strong className="text-ink-primary">{deleteTarget.votes}</strong> accepted{" "}
                {deleteTarget.votes === 1 ? "ballot" : "ballots"}. Ballots are immutable and cannot be deleted.{" "}
                {deleteTarget.status === "ARCHIVED"
                  ? "This poll is already archived — click Hide archived above the poll list to hide it."
                  : "Use Manage Poll → Close / Archive to hide it cleanly instead."}
              </p>
            ) : deleteTarget.status !== "DRAFT" && deleteTarget.status !== "ARCHIVED" ? (
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                This poll is currently <strong>{deleteTarget.status}</strong>. To permanently delete an empty poll,
                first open <strong>Manage Poll</strong>, close it, and click <strong>Archive</strong>.
              </p>
            ) : (
              <>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                  This empty <strong>{deleteTarget.status}</strong> poll and all its candidates/codes will be permanently deleted.
                  This action is recorded in the audit log and cannot be undone.
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-ink-primary">
                  <input
                    type="checkbox"
                    checked={deleteAck}
                    onChange={(e) => setDeleteAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-danger"
                  />
                  <span>I understand this poll will be permanently deleted.</span>
                </label>
              </>
            )}

            {deleteError && (
              <p className="mt-3 rounded-control border border-danger/45 bg-danger/10 p-2.5 text-xs text-ink-primary">
                {deleteError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteAck(false);
                  setDeleteError(null);
                }}
                className="min-h-[42px] rounded-control border border-line-strong px-4 text-xs font-medium text-ink-primary"
              >
                Close
              </button>
              {deleteTarget.votes === 0 &&
                (deleteTarget.status === "DRAFT" || deleteTarget.status === "ARCHIVED") && (
                  <button
                    type="button"
                    disabled={!deleteAck || actionBusy}
                    onClick={handleDeletePoll}
                    className="min-h-[42px] rounded-control bg-danger px-4 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    Delete Permanently
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  subLabel,
  icon,
  highlight,
}: {
  label: string;
  value: number;
  subLabel?: string;
  icon: React.ReactNode;
  highlight?: "live";
}) {
  return (
    <div
      className={`rounded-card border p-3.5 ${
        highlight === "live"
          ? "border-live/35 bg-live/5"
          : "border-line-subtle bg-surface"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-ink-muted">{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-2xl font-bold tabular-nums text-ink-primary">
        {value.toLocaleString("en-IN")}
      </div>
      {subLabel && (
        <p className="mt-0.5 text-[10px] font-medium text-ink-muted">
          {subLabel}
        </p>
      )}
    </div>
  );
}
