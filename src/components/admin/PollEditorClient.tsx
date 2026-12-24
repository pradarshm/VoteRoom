"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  PauseCircle,
  Play,
  Plus,
  Save,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/i18n";
import {
  VotingModeSelector,
  type VotingModeValue,
} from "@/components/admin/VotingModeSelector";

interface CandidateRow {
  id: string;
  name: string;
  nameHi: string | null;
  bio: string | null;
  bioHi: string | null;
  photoKey: string | null;
  photoFocalX: number;
  photoFocalY: number;
  sortOrder: number;
  votes: number;
  percentageLabel: string;
}

interface PollData {
  id: string;
  slug: string;
  title: string;
  titleHi: string | null;
  description: string | null;
  descriptionHi: string | null;
  rules: string | null;
  rulesHi: string | null;
  bannerKey: string | null;
  status: string;
  effectiveStatus: string;
  votingMode: VotingModeValue;
  resultVisibility: "LIVE" | "AFTER_VOTING" | "AFTER_CLOSE";
  activityMode: "LIVE_20" | "DELAYED_GROUPED" | "OFF";
  opinionMode: "DISABLED" | "ADMIN_ONLY" | "MODERATED_PUBLIC";
  shuffleCandidates: boolean;
  isFeatured: boolean;
  startsAt: string;
  endsAt: string;
  closedAt: string | null;
  timezone: string;
  contactEmail: string | null;
  privacyNotice: string | null;
  privacyNoticeHi: string | null;
  candidates: CandidateRow[];
}

interface InvitationRow {
  id: string;
  batchId: string;
  label: string | null;
  status: "AVAILABLE" | "REDEEMED" | "REVOKED" | "EXPIRED";
  expiresAt: string;
  revokedAt: string | null;
  redeemedAt: string | null;
}

interface OpinionRow {
  id: string;
  body: string;
  publicConsent: boolean;
  moderationState: "PENDING" | "APPROVED" | "HIDDEN" | "REMOVED";
  timeBucket: string;
}

type Tab = "settings" | "candidates" | "invitations" | "opinions" | "preview";

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PollEditorClient({ pollId }: { pollId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("settings");
  const [poll, setPoll] = useState<PollData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Settings form state
  const [form, setForm] = useState({
    title: "",
    titleHi: "",
    slug: "",
    description: "",
    descriptionHi: "",
    rules: "",
    rulesHi: "",
    bannerKey: "" as string,
    votingMode: "STRICT_IP" as VotingModeValue,
    resultVisibility: "LIVE" as "LIVE" | "AFTER_VOTING" | "AFTER_CLOSE",
    activityMode: "LIVE_20" as "LIVE_20" | "DELAYED_GROUPED" | "OFF",
    opinionMode: "ADMIN_ONLY" as "DISABLED" | "ADMIN_ONLY" | "MODERATED_PUBLIC",
    shuffleCandidates: false,
    isFeatured: false,
    startsAt: "",
    endsAt: "",
    timezone: "Asia/Kolkata",
    contactEmail: "",
  });

  // Candidate add & inline edit state
  const [newCandName, setNewCandName] = useState("");
  const [newCandNameHi, setNewCandNameHi] = useState("");
  const [newCandBio, setNewCandBio] = useState("");
  const [newCandPhotoKey, setNewCandPhotoKey] = useState<string>("");
  const [newCandFocalX, setNewCandFocalX] = useState(50);
  const [newCandFocalY, setNewCandFocalY] = useState(50);
  const [editingCandId, setEditingCandId] = useState<string | null>(null);
  const [editCandForm, setEditCandForm] = useState({
    name: "",
    nameHi: "",
    bio: "",
    bioHi: "",
    photoFocalX: 50,
    photoFocalY: 50,
  });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Invitations state
  const [invSummary, setInvSummary] = useState({
    total: 0,
    available: 0,
    redeemed: 0,
    revoked: 0,
    expired: 0,
  });
  const [invRows, setInvRows] = useState<InvitationRow[]>([]);
  const [invCount, setInvCount] = useState(5);
  const [invExpiry, setInvExpiry] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 7 * 24 * 3600_000).toISOString())
  );
  const [invLabelPrefix, setInvLabelPrefix] = useState("Voter");
  const [oneTimeCodes, setOneTimeCodes] = useState<
    Array<{ label: string; code: string; expiresAt: string }>
  >([]);

  // Opinions state
  const [opinions, setOpinions] = useState<OpinionRow[]>([]);

  // Close & Delete confirmation modals
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeAck, setCloseAck] = useState(false);
  const [closeReason, setCloseReason] = useState("");
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteAck, setDeleteAck] = useState(false);

  // Preview viewport switcher
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");

  const flash = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") {
      setTimeout(() => setNotice(null), 4000);
    }
  };

  const loadPoll = useCallback(async () => {
    const res = await fetch(`/api/admin/polls/${pollId}`, { cache: "no-store" });
    if (!res.ok) {
      setLoading(false);
      return;
    }
    const data = await res.json();
    const p = data.poll as PollData;
    setPoll(p);
    setForm({
      title: p.title,
      titleHi: p.titleHi || "",
      slug: p.slug,
      description: p.description || "",
      descriptionHi: p.descriptionHi || "",
      rules: p.rules || "",
      rulesHi: p.rulesHi || "",
      bannerKey: p.bannerKey || "",
      votingMode: p.votingMode,
      resultVisibility: p.resultVisibility,
      activityMode: p.activityMode,
      opinionMode: p.opinionMode,
      shuffleCandidates: p.shuffleCandidates,
      isFeatured: p.isFeatured,
      startsAt: toLocalDateTimeInput(p.startsAt),
      endsAt: toLocalDateTimeInput(p.endsAt),
      timezone: p.timezone,
      contactEmail: p.contactEmail || "",
    });
    setLoading(false);
  }, [pollId]);

  const loadInvitations = useCallback(async () => {
    const res = await fetch(`/api/admin/polls/${pollId}/invitations`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setInvSummary(data.summary);
    setInvRows(data.invitations || []);
  }, [pollId]);

  const loadOpinions = useCallback(async () => {
    const res = await fetch(`/api/admin/polls/${pollId}/opinions`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setOpinions(data.opinions || []);
  }, [pollId]);

  useEffect(() => {
    loadPoll();
  }, [loadPoll]);

  useEffect(() => {
    if (!closeModalOpen && !deleteModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCloseModalOpen(false);
        setDeleteModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeModalOpen, deleteModalOpen]);

  useEffect(() => {
    if (tab === "invitations") loadInvitations();
    if (tab === "opinions") loadOpinions();
  }, [tab, loadInvitations, loadOpinions]);

  const uploadImageFile = async (
    file: File,
    kind: "candidate" | "banner"
  ): Promise<string | null> => {
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("kind", kind);
      const res = await fetch("/api/admin/uploads", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.message || data.error || "Image upload failed.");
        return null;
      }
      return data.key as string;
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          titleHi: form.titleHi || null,
          slug: form.slug,
          description: form.description || null,
          descriptionHi: form.descriptionHi || null,
          rules: form.rules || null,
          rulesHi: form.rulesHi || null,
          bannerKey: form.bannerKey || null,
          votingMode: form.votingMode,
          resultVisibility: form.resultVisibility,
          activityMode: form.activityMode,
          opinionMode: form.opinionMode,
          shuffleCandidates: form.shuffleCandidates,
          isFeatured: form.isFeatured,
          startsAt: new Date(form.startsAt).toISOString(),
          endsAt: new Date(form.endsAt).toISOString(),
          timezone: form.timezone,
          contactEmail: form.contactEmail || "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.message || data.error || "Could not save draft.");
        return;
      }
      flash("ok", "Draft settings saved.");
      await loadPoll();
    } finally {
      setBusy(false);
    }
  };

  const runLifecycle = async (
    action: string,
    extra: Record<string, unknown> = {}
  ) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.error || "Action could not be completed.");
        return;
      }
      if (action === "duplicate" && data.poll?.id) {
        router.push(`/admin/polls/${data.poll.id}`);
        return;
      }
      setCloseModalOpen(false);
      setCloseAck(false);
      setCloseReason("");
      flash("ok", `Poll updated (${action}).`);
      await loadPoll();
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePoll = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmDelete: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteModalOpen(false);
        flash("err", data.message || data.error || "Could not delete poll.");
        return;
      }
      router.push("/admin");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAddCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}/candidates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCandName.trim(),
          nameHi: newCandNameHi.trim() || null,
          bio: newCandBio.trim() || null,
          photoKey: newCandPhotoKey || null,
          photoFocalX: newCandFocalX,
          photoFocalY: newCandFocalY,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.issues?.[0]?.message || data.error || "Could not add candidate.");
        return;
      }
      setNewCandName("");
      setNewCandNameHi("");
      setNewCandBio("");
      setNewCandPhotoKey("");
      setNewCandFocalX(50);
      setNewCandFocalY(50);
      flash("ok", "Candidate added.");
      await loadPoll();
    } finally {
      setBusy(false);
    }
  };

  const handleMoveCandidate = async (index: number, delta: -1 | 1) => {
    if (!poll) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= poll.candidates.length) return;
    const ordered = [...poll.candidates];
    const [item] = ordered.splice(index, 1);
    ordered.splice(targetIdx, 0, item);

    const res = await fetch(`/api/admin/polls/${pollId}/candidates`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: ordered.map((c) => c.id) }),
    });
    if (res.ok) await loadPoll();
  };

  const handleUpdateCandidate = async (
    candidateId: string,
    patch: {
      name?: string;
      nameHi?: string | null;
      bio?: string | null;
      bioHi?: string | null;
      photoKey?: string | null;
      photoFocalX?: number;
      photoFocalY?: number;
    }
  ) => {
    const res = await fetch(
      `/api/admin/polls/${pollId}/candidates/${candidateId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    );
    if (res.ok) {
      flash("ok", "Candidate updated.");
      setEditingCandId(null);
      await loadPoll();
    } else {
      const data = await res.json();
      flash("err", data.issues?.[0]?.message || data.error || "Could not update candidate.");
    }
  };

  const handleDeleteCandidate = async (candidateId: string) => {
    const res = await fetch(
      `/api/admin/polls/${pollId}/candidates/${candidateId}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      flash("ok", "Candidate removed.");
      await loadPoll();
    } else {
      const data = await res.json();
      flash("err", data.error || "Could not remove candidate.");
    }
  };

  const handleGenerateInvites = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/polls/${pollId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: Number(invCount),
          expiresAt: new Date(invExpiry).toISOString(),
          labelPrefix: invLabelPrefix.trim() || "Voter",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.error || "Failed to generate invitation codes.");
        return;
      }
      setOneTimeCodes(data.codes || []);
      flash("ok", `Generated ${data.count} single-use invitation codes. Save them now.`);
      await loadInvitations();
    } finally {
      setBusy(false);
    }
  };

  const downloadOneTimeCodes = () => {
    const safeCsv = (value: string) => {
      const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = [
      "Label,Invitation Code,Expires At (UTC)",
      ...oneTimeCodes.map((c) =>
        [safeCsv(c.label), safeCsv(c.code), safeCsv(c.expiresAt)].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voteroom-${poll?.slug || "poll"}-invitations-ONE-TIME.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch(
      `/api/admin/polls/${pollId}/invitations/${inviteId}/revoke`,
      { method: "POST" }
    );
    if (res.ok) {
      flash("ok", "Invitation revoked.");
      await loadInvitations();
    }
  };

  const handleModerateOpinion = async (
    opinionId: string,
    action: "approve" | "hide" | "remove"
  ) => {
    const res = await fetch(`/api/admin/polls/${pollId}/opinions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opinionId, action }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash("err", data.error || "Moderation failed.");
      return;
    }
    flash("ok", `Opinion marked ${action}d. Vote totals unchanged.`);
    await loadOpinions();
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-accent" />
      </div>
    );
  }

  if (!poll) {
    return (
      <div className="rounded-card border border-line-subtle bg-surface p-8 text-center">
        <p className="text-sm text-ink-secondary">Poll not found.</p>
        <Link href="/admin" className="mt-4 inline-block text-sm text-accent hover:underline">
          Back to overview
        </Link>
      </div>
    );
  }

  const isDraft = poll.status === "DRAFT";
  const isArchived = poll.status === "ARCHIVED";
  const isClosed = poll.effectiveStatus === "CLOSED" || isArchived;

  return (
    <div className="space-y-5">
      {/* Top breadcrumb + lifecycle action bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to overview
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-ink-primary sm:text-2xl">
              {poll.title}
            </h1>
            <span className="rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-accent">
              {poll.effectiveStatus}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Canonical URL: <code className="text-accent">/p/{poll.slug}</code> ·{" "}
            {poll.candidates.reduce((s, c) => s + c.votes, 0)} accepted votes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDraft && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => runLifecycle("schedule")}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent"
              >
                Schedule
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => runLifecycle("start")}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-live px-4 text-xs font-semibold text-slate-950 hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                Publish Live
              </button>
            </>
          )}

          {poll.effectiveStatus === "LIVE" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle("pause")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-warning/45 bg-warning/10 px-3.5 text-xs font-semibold text-warning hover:bg-warning/20"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              Pause
            </button>
          )}

          {poll.status === "PAUSED" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle("resume")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-live px-4 text-xs font-semibold text-slate-950"
            >
              <Play className="h-3.5 w-3.5" />
              Resume
            </button>
          )}

          {!isDraft && !isArchived && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle(poll.isFeatured ? "unfeature" : "feature")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-warning hover:text-warning"
            >
              <Star className={`h-3.5 w-3.5 ${poll.isFeatured ? "fill-warning text-warning" : ""}`} />
              {poll.isFeatured ? "Featured" : "Set Featured"}
            </button>
          )}

          {!isDraft && !isClosed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCloseModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-danger/50 bg-danger/10 px-3.5 text-xs font-semibold text-danger hover:bg-danger/20"
            >
              <Lock className="h-3.5 w-3.5" />
              Close Poll
            </button>
          )}

          {poll.effectiveStatus === "CLOSED" && poll.status !== "ARCHIVED" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle("archive")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary"
            >
              <Archive className="h-3.5 w-3.5" />
              Archive
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => runLifecycle("duplicate")}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicate as new room
          </button>

          <Link
            href={`/admin/polls/${poll.id}/report`}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
          >
            <FileText className="h-3.5 w-3.5" />
            Report
          </Link>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDeleteAck(false);
              setDeleteModalOpen(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-danger/40 bg-danger/10 px-3.5 text-xs font-medium text-danger hover:bg-danger/20 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      {/* Frozen after publication banner */}
      {!isDraft && (
        <div className="rounded-control border border-accent/30 bg-accent/10 p-3.5 text-xs leading-relaxed text-ink-secondary">
          <strong className="text-ink-primary">Published polls are frozen:</strong>{" "}
          Candidate identities, ballot rules, privacy settings, voting mode, and deadlines cannot be edited after publication.
          To make corrections, click <strong>Duplicate as new room</strong> to create a fresh draft with zero votes.
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-control border p-3 text-xs font-medium ${
            notice.kind === "ok"
              ? "border-live/40 bg-live/10 text-ink-primary"
              : "border-danger/45 bg-danger/10 text-ink-primary"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {notice.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-live" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-danger" />
            )}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-line-subtle pb-2">
        {(
          [
            { id: "settings", label: "Settings & Rules" },
            { id: "candidates", label: `Candidates (${poll.candidates.length})` },
            { id: "invitations", label: "Invitations" },
            { id: "opinions", label: "Opinions" },
            { id: "preview", label: "Preview" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[40px] rounded-control px-3.5 text-xs font-semibold transition ${
              tab === t.id
                ? "bg-accent text-accent-ink"
                : "bg-surface text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: Settings */}
      {tab === "settings" && (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-card border border-line-subtle bg-surface p-5 sm:p-6"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Title (English)">
              <input
                type="text"
                disabled={!isDraft}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Title (Hindi — optional)">
              <input
                type="text"
                disabled={!isDraft}
                value={form.titleHi}
                onChange={(e) => setForm({ ...form, titleHi: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="URL Slug">
              <input
                type="text"
                disabled={!isDraft}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                className="input-field font-mono text-xs"
              />
            </Field>
            <Field label="Timezone">
              <input
                type="text"
                disabled={!isDraft}
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Opens At">
              <input
                type="datetime-local"
                disabled={!isDraft}
                value={form.startsAt}
                onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Closes At">
              <input
                type="datetime-local"
                disabled={!isDraft}
                value={form.endsAt}
                onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Description (English)">
              <textarea
                rows={2}
                disabled={!isDraft}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="input-field py-2"
              />
            </Field>
            <Field label="Description (Hindi — optional)">
              <textarea
                rows={2}
                disabled={!isDraft}
                value={form.descriptionHi}
                onChange={(e) => setForm({ ...form, descriptionHi: e.target.value })}
                className="input-field py-2"
              />
            </Field>
            <Field label="Rules (English)">
              <textarea
                rows={2}
                disabled={!isDraft}
                value={form.rules}
                onChange={(e) => setForm({ ...form, rules: e.target.value })}
                className="input-field py-2"
              />
            </Field>
            <Field label="Contact Email (footer)">
              <input
                type="email"
                disabled={!isDraft}
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                className="input-field"
              />
            </Field>
          </div>

          {/* Dedicated Voting Security Mode section */}
          <div className="border-t border-line-subtle pt-4">
            <VotingModeSelector
              value={form.votingMode}
              disabled={!isDraft}
              onChange={(next) => setForm({ ...form, votingMode: next })}
              onDuplicateRoom={!isDraft ? () => runLifecycle("duplicate") : undefined}
            />
          </div>

          {/* Visibility & Privacy Policy selectors */}
          <div className="grid grid-cols-1 gap-4 border-t border-line-subtle pt-4 sm:grid-cols-3">
            <Field label="Result Visibility">
              <select
                disabled={!isDraft}
                value={form.resultVisibility}
                onChange={(e) =>
                  setForm({
                    ...form,
                    resultVisibility: e.target.value as
                      | "LIVE"
                      | "AFTER_VOTING"
                      | "AFTER_CLOSE",
                  })
                }
                className="input-field text-xs"
              >
                <option value="LIVE">Live for everyone</option>
                <option value="AFTER_VOTING">After voting (receipt-only)</option>
                <option value="AFTER_CLOSE">After close</option>
              </select>
            </Field>

            <Field label="Activity Feed">
              <select
                disabled={!isDraft}
                value={form.activityMode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    activityMode: e.target.value as
                      | "LIVE_20"
                      | "DELAYED_GROUPED"
                      | "OFF",
                  })
                }
                className="input-field text-xs"
              >
                <option value="LIVE_20">Live latest 20</option>
                <option value="DELAYED_GROUPED">Delayed grouped counts</option>
                <option value="OFF">Activity off</option>
              </select>
            </Field>

            <Field label="Voter Opinions">
              <select
                disabled={!isDraft}
                value={form.opinionMode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    opinionMode: e.target.value as
                      | "DISABLED"
                      | "ADMIN_ONLY"
                      | "MODERATED_PUBLIC",
                  })
                }
                className="input-field text-xs"
              >
                <option value="DISABLED">Disabled</option>
                <option value="ADMIN_ONLY">Admin-only (default)</option>
                <option value="MODERATED_PUBLIC">Moderated public (opt-in)</option>
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-line-subtle pt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
              <input
                type="checkbox"
                disabled={!isDraft}
                checked={form.shuffleCandidates}
                onChange={(e) =>
                  setForm({ ...form, shuffleCandidates: e.target.checked })
                }
                className="h-4 w-4 accent-accent"
              />
              Fair initial candidate shuffle per visitor session
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
              <input
                type="checkbox"
                disabled={!isDraft}
                checked={form.isFeatured}
                onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                className="h-4 w-4 accent-accent"
              />
              Featured poll on homepage (/)
            </label>
          </div>

          {/* Banner upload */}
          <div className="border-t border-line-subtle pt-4">
            <p className="text-xs font-medium text-ink-secondary">
              Optional poll banner (JPEG, PNG, WebP up to 5 MB)
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {form.bannerKey && (
                <img
                  src={`/api/media/${form.bannerKey}`}
                  alt="Poll banner preview"
                  className="h-16 w-48 rounded-lg border border-line-subtle object-cover"
                />
              )}
              {isDraft && (
                <>
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent">
                    <ImagePlus className="h-4 w-4 text-accent" />
                    <span>{uploadingPhoto ? "Uploading…" : "Upload banner"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingPhoto}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        const key = await uploadImageFile(file, "banner");
                        if (key) setForm((f) => ({ ...f, bannerKey: key }));
                      }}
                    />
                  </label>
                  {form.bannerKey && (
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, bannerKey: "" }))}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-danger/35 px-3 text-xs font-medium text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove banner
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {isDraft && (
            <div className="flex justify-end border-t border-line-subtle pt-4">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-control bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                Save draft changes
              </button>
            </div>
          )}

          <style jsx>{`
            .input-field {
              margin-top: 0.35rem;
              min-height: 42px;
              width: 100%;
              border-radius: 12px;
              border: 1px solid var(--line-subtle);
              background-color: var(--surface-muted);
              padding: 0 0.75rem;
              font-size: 0.875rem;
              color: var(--ink-primary);
            }
            .input-field:disabled {
              opacity: 0.65;
              cursor: not-allowed;
            }
          `}</style>
        </form>
      )}

      {/* TAB: Candidates */}
      {tab === "candidates" && (
        <div className="space-y-5">
          {isDraft && (
            <form
              onSubmit={handleAddCandidate}
              className="rounded-card border border-line-subtle bg-surface p-5"
            >
              <h2 className="text-sm font-semibold text-ink-primary">
                Add candidate (2 to 30 allowed)
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  placeholder="Candidate name (English)"
                  value={newCandName}
                  onChange={(e) => setNewCandName(e.target.value)}
                  className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                />
                <input
                  type="text"
                  placeholder="Hindi name (optional)"
                  value={newCandNameHi}
                  onChange={(e) => setNewCandNameHi(e.target.value)}
                  className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                />
                <input
                  type="text"
                  placeholder="Short description / bio"
                  value={newCandBio}
                  onChange={(e) => setNewCandBio(e.target.value)}
                  className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-4">
                <div className="relative h-20 w-24 overflow-hidden rounded-xl border border-line-subtle bg-surface-muted">
                  {newCandPhotoKey ? (
                    <img
                      src={`/api/media/${newCandPhotoKey}`}
                      alt="Preview"
                      className="h-full w-full object-cover"
                      style={{ objectPosition: `${newCandFocalX}% ${newCandFocalY}%` }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[11px] text-ink-muted">
                      No photo
                    </div>
                  )}
                </div>

                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent">
                  <ImagePlus className="h-4 w-4 text-accent" />
                  <span>{uploadingPhoto ? "Uploading…" : "Upload photo"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingPhoto}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const key = await uploadImageFile(file, "candidate");
                      if (key) setNewCandPhotoKey(key);
                    }}
                  />
                </label>

                {newCandPhotoKey && (
                  <div className="flex items-center gap-3 text-[11px] text-ink-secondary">
                    <label>
                      Crop X: {newCandFocalX}%
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={newCandFocalX}
                        onChange={(e) => setNewCandFocalX(Number(e.target.value))}
                        className="ml-2 w-20 align-middle"
                      />
                    </label>
                    <label>
                      Crop Y: {newCandFocalY}%
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={newCandFocalY}
                        onChange={(e) => setNewCandFocalY(Number(e.target.value))}
                        className="ml-2 w-20 align-middle"
                      />
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || uploadingPhoto}
                  className="ml-auto inline-flex min-h-[42px] items-center gap-1.5 rounded-control bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  Add candidate
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {poll.candidates.map((c, idx) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-3 rounded-card border border-line-subtle bg-surface p-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-line-subtle bg-surface-muted">
                    {c.photoKey ? (
                      <img
                        src={`/api/media/${c.photoKey}`}
                        alt={c.name}
                        className="h-full w-full object-cover"
                        style={{
                          objectPosition: `${c.photoFocalX}% ${c.photoFocalY}%`,
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-lg font-bold text-accent">
                        {c.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-ink-primary">
                        {c.name}
                      </h3>
                      <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                        {c.votes} ({c.percentageLabel})
                      </span>
                    </div>
                    {c.nameHi && (
                      <p className="text-xs text-ink-secondary">{c.nameHi}</p>
                    )}
                    {c.bio && (
                      <p className="mt-1 line-clamp-2 text-xs text-ink-muted">
                        {c.bio}
                      </p>
                    )}
                  </div>
                </div>

                {isDraft && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveCandidate(idx, -1)}
                        aria-label="Move up"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-subtle text-ink-secondary hover:border-accent disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === poll.candidates.length - 1}
                        onClick={() => handleMoveCandidate(idx, 1)}
                        aria-label="Move down"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-subtle text-ink-secondary hover:border-accent disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>

                      <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-line-subtle px-2.5 text-[11px] font-medium text-ink-secondary hover:border-accent hover:text-ink-primary">
                        <ImagePlus className="h-3.5 w-3.5" />
                        Replace photo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            const key = await uploadImageFile(file, "candidate");
                            if (key) await handleUpdateCandidate(c.id, { photoKey: key });
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          if (editingCandId === c.id) {
                            setEditingCandId(null);
                          } else {
                            setEditingCandId(c.id);
                            setEditCandForm({
                              name: c.name,
                              nameHi: c.nameHi || "",
                              bio: c.bio || "",
                              bioHi: c.bioHi || "",
                              photoFocalX: c.photoFocalX,
                              photoFocalY: c.photoFocalY,
                            });
                          }
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-line-strong px-2.5 text-[11px] font-medium text-ink-primary hover:border-accent"
                      >
                        {editingCandId === c.id ? "Close edit" : "Edit"}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteCandidate(c.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-danger/35 px-2.5 text-[11px] font-medium text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                )}

                {isDraft && editingCandId === c.id && (
                  <div className="space-y-2.5 border-t border-line-subtle pt-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editCandForm.name}
                        onChange={(e) =>
                          setEditCandForm((f) => ({ ...f, name: e.target.value }))
                        }
                        placeholder="Candidate name (English)"
                        className="min-h-[38px] rounded-lg border border-line-subtle bg-surface-muted px-2.5 text-xs text-ink-primary"
                      />
                      <input
                        type="text"
                        value={editCandForm.nameHi}
                        onChange={(e) =>
                          setEditCandForm((f) => ({ ...f, nameHi: e.target.value }))
                        }
                        placeholder="Hindi name (optional)"
                        className="min-h-[38px] rounded-lg border border-line-subtle bg-surface-muted px-2.5 text-xs text-ink-primary"
                      />
                      <input
                        type="text"
                        value={editCandForm.bio}
                        onChange={(e) =>
                          setEditCandForm((f) => ({ ...f, bio: e.target.value }))
                        }
                        placeholder="Bio (English)"
                        className="min-h-[38px] rounded-lg border border-line-subtle bg-surface-muted px-2.5 text-xs text-ink-primary"
                      />
                      <input
                        type="text"
                        value={editCandForm.bioHi}
                        onChange={(e) =>
                          setEditCandForm((f) => ({ ...f, bioHi: e.target.value }))
                        }
                        placeholder="Bio (Hindi)"
                        className="min-h-[38px] rounded-lg border border-line-subtle bg-surface-muted px-2.5 text-xs text-ink-primary"
                      />
                    </div>
                    {c.photoKey && (
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-ink-secondary">
                        <label>
                          Crop X: {editCandForm.photoFocalX}%
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={editCandForm.photoFocalX}
                            onChange={(e) =>
                              setEditCandForm((f) => ({
                                ...f,
                                photoFocalX: Number(e.target.value),
                              }))
                            }
                            className="ml-2 w-24 align-middle"
                          />
                        </label>
                        <label>
                          Crop Y: {editCandForm.photoFocalY}%
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={editCandForm.photoFocalY}
                            onChange={(e) =>
                              setEditCandForm((f) => ({
                                ...f,
                                photoFocalY: Number(e.target.value),
                              }))
                            }
                            className="ml-2 w-24 align-middle"
                          />
                        </label>
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCandId(null)}
                        className="min-h-[34px] rounded-lg border border-line-subtle px-3 text-[11px] text-ink-secondary"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateCandidate(c.id, {
                            name: editCandForm.name.trim(),
                            nameHi: editCandForm.nameHi.trim() || null,
                            bio: editCandForm.bio.trim() || null,
                            bioHi: editCandForm.bioHi.trim() || null,
                            photoFocalX: editCandForm.photoFocalX,
                            photoFocalY: editCandForm.photoFocalY,
                          })
                        }
                        className="min-h-[34px] rounded-lg bg-accent px-3 text-[11px] font-semibold text-accent-ink"
                      >
                        Save candidate
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: Invitations */}
      {tab === "invitations" && (
        <div className="space-y-5">
          {poll.votingMode !== "INVITATION" ? (
            <div className="rounded-card border border-line-subtle bg-surface p-6 text-sm text-ink-secondary">
              This poll uses <strong>Strict Public IP mode</strong>. Invitation codes are only active when Voting Rule is set to Single-use Invitation Codes before publishing.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <MiniStat label="Total" value={invSummary.total} />
                <MiniStat label="Available" value={invSummary.available} />
                <MiniStat label="Redeemed" value={invSummary.redeemed} />
                <MiniStat label="Revoked" value={invSummary.revoked} />
                <MiniStat label="Expired" value={invSummary.expired} />
              </div>

              {!isClosed && (
                <form
                  onSubmit={handleGenerateInvites}
                  className="rounded-card border border-line-subtle bg-surface p-5"
                >
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                    <KeyRound className="h-4 w-4 text-accent" />
                    Issue single-use invitation codes
                  </h2>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Codes are generated with 128-bit entropy. Only cryptographic digests are saved in PostgreSQL — raw codes appear once below for private download and are never linked to ballots.
                  </p>
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={invCount}
                      onChange={(e) => setInvCount(Number(e.target.value))}
                      className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                      aria-label="Number of codes"
                    />
                    <input
                      type="text"
                      value={invLabelPrefix}
                      onChange={(e) => setInvLabelPrefix(e.target.value)}
                      placeholder="Label prefix"
                      className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-sm text-ink-primary"
                    />
                    <input
                      type="datetime-local"
                      value={invExpiry}
                      onChange={(e) => setInvExpiry(e.target.value)}
                      className="min-h-[42px] rounded-control border border-line-subtle bg-surface-muted px-3 text-xs text-ink-primary"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[42px] rounded-control bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                    >
                      Generate batch
                    </button>
                  </div>
                </form>
              )}

              {oneTimeCodes.length > 0 && (
                <div className="rounded-card border border-warning/45 bg-warning/10 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-ink-primary">
                        One-time private download ({oneTimeCodes.length} codes)
                      </h3>
                      <p className="text-xs text-ink-secondary">
                        Download or copy these codes now. Refreshing clears them permanently.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={downloadOneTimeCodes}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-warning px-4 text-xs font-semibold text-slate-950"
                    >
                      <Download className="h-4 w-4" />
                      Download CSV
                    </button>
                  </div>
                  <div className="mt-3 grid max-h-60 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2 md:grid-cols-3">
                    {oneTimeCodes.map((c) => (
                      <div
                        key={c.code}
                        className="rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs"
                      >
                        <div className="text-ink-muted">{c.label}</div>
                        <div className="mt-0.5 font-mono font-semibold text-ink-primary">
                          {c.code}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-card border border-line-subtle bg-surface">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line-subtle bg-surface-muted text-ink-muted">
                    <tr>
                      <th className="px-4 py-2.5">Label</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Expires</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {invRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-ink-muted">
                          No invitation codes issued yet.
                        </td>
                      </tr>
                    ) : (
                      invRows.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 text-ink-primary">{inv.label || "—"}</td>
                          <td className="px-4 py-2.5 font-semibold text-accent">{inv.status}</td>
                          <td className="px-4 py-2.5 tabular-nums text-ink-secondary">
                            {formatDateTime(inv.expiresAt, poll.timezone, "en")}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {inv.status === "AVAILABLE" && (
                              <button
                                type="button"
                                onClick={() => handleRevokeInvite(inv.id)}
                                className="text-xs font-medium text-danger hover:underline"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: Opinions */}
      {tab === "opinions" && (
        <div className="space-y-4">
          <div className="rounded-control border border-line-subtle bg-surface-muted p-3.5 text-xs text-ink-secondary">
            <MessageSquare className="mr-1.5 inline h-3.5 w-3.5 text-accent" />
            Opinions are stored independently with <strong>no selected candidate</strong> attached. Approving, hiding, or removing any note leaves all vote counts unchanged.
          </div>

          {opinions.length === 0 ? (
            <div className="rounded-card border border-line-subtle bg-surface p-8 text-center text-xs text-ink-muted">
              No optional opinions have been submitted for this poll yet.
            </div>
          ) : (
            <div className="space-y-3">
              {opinions.map((o) => (
                <div
                  key={o.id}
                  className="rounded-card border border-line-subtle bg-surface p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-line-strong px-2 py-0.5 font-semibold text-accent">
                        {o.moderationState}
                      </span>
                      <span>
                        {o.publicConsent ? "Opted-in for public" : "Admin-only (no public consent)"}
                      </span>
                    </div>
                    <span className="tabular-nums">
                      {formatDateTime(o.timeBucket, poll.timezone, "en")}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-primary">
                    {o.body}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {poll.opinionMode === "MODERATED_PUBLIC" && o.publicConsent && o.moderationState !== "APPROVED" && (
                      <button
                        type="button"
                        onClick={() => handleModerateOpinion(o.id, "approve")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-live/15 px-3 text-xs font-semibold text-live hover:bg-live/25"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Approve public
                      </button>
                    )}
                    {o.moderationState !== "HIDDEN" && o.moderationState !== "REMOVED" && (
                      <button
                        type="button"
                        onClick={() => handleModerateOpinion(o.id, "hide")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line-strong px-3 text-xs font-medium text-ink-secondary hover:text-ink-primary"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Hide
                      </button>
                    )}
                    {o.moderationState !== "REMOVED" && (
                      <button
                        type="button"
                        onClick={() => handleModerateOpinion(o.id, "remove")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-danger/35 px-3 text-xs font-medium text-danger hover:bg-danger/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove text
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: Preview */}
      {tab === "preview" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewDevice("desktop")}
                className={`min-h-[38px] rounded-control px-3.5 text-xs font-semibold ${
                  previewDevice === "desktop"
                    ? "bg-accent text-accent-ink"
                    : "border border-line-subtle bg-surface text-ink-secondary"
                }`}
              >
                Desktop (1280px)
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice("mobile")}
                className={`min-h-[38px] rounded-control px-3.5 text-xs font-semibold ${
                  previewDevice === "mobile"
                    ? "bg-accent text-accent-ink"
                    : "border border-line-subtle bg-surface text-ink-secondary"
                }`}
              >
                Mobile (390px)
              </button>
            </div>
            <Link
              href={`/admin/polls/${poll.id}/preview`}
              target="_blank"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent"
            >
              Open full preview
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="flex justify-center overflow-x-auto rounded-card border border-line-subtle bg-surface-muted p-4">
            <iframe
              title="Poll preview"
              src={`/admin/polls/${poll.id}/preview`}
              className={`h-[680px] rounded-xl border border-line-strong bg-canvas transition-all ${
                previewDevice === "mobile" ? "w-[390px]" : "w-full"
              }`}
            />
          </div>
        </div>
      )}

      {/* Irreversible close confirmation dialog */}
      {closeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-sheet border border-danger/45 bg-surface p-6 shadow-sheet">
            <h2 className="text-lg font-bold text-ink-primary">
              Close this poll permanently?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
              Closing is irreversible. No new votes will be accepted and closed polls cannot be reopened (you can only duplicate into a new draft).
            </p>
            <input
              type="text"
              placeholder="Optional audit reason (e.g. Scheduled wrap-up)"
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
              className="mt-3 min-h-[42px] w-full rounded-control border border-line-subtle bg-surface-muted px-3 text-xs text-ink-primary"
            />
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-ink-primary">
              <input
                type="checkbox"
                checked={closeAck}
                onChange={(e) => setCloseAck(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-danger"
              />
              <span>I understand closing this poll is permanent and cannot be undone.</span>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                className="min-h-[42px] rounded-control border border-line-strong px-4 text-xs font-medium text-ink-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!closeAck || busy}
                onClick={() =>
                  runLifecycle("close", {
                    confirmIrreversibleClose: true,
                    reason: closeReason,
                  })
                }
                className="min-h-[42px] rounded-control bg-danger px-4 text-xs font-semibold text-white disabled:opacity-45"
              >
                Close Poll Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete poll confirmation modal */}
      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-sheet border border-danger/45 bg-surface p-6 shadow-sheet">
            <h2 className="text-lg font-bold text-ink-primary">
              Delete this poll permanently?
            </h2>
            {poll.candidates.reduce((s, c) => s + c.votes, 0) > 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                This poll has accepted ballots and cannot be deleted (ballots are immutable).
                Use <strong>Close Poll → Archive</strong> instead.
              </p>
            ) : !isDraft && !isArchived ? (
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                Close and <strong>Archive</strong> this empty poll first, then delete it permanently.
              </p>
            ) : (
              <>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                  This empty <strong>{poll.status}</strong> poll will be permanently removed (logged in the audit trail).
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-ink-primary">
                  <input
                    type="checkbox"
                    checked={deleteAck}
                    onChange={(e) => setDeleteAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-danger"
                  />
                  <span>I understand this deletion cannot be undone.</span>
                </label>
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="min-h-[42px] rounded-control border border-line-strong px-4 text-xs font-medium text-ink-primary"
              >
                Close
              </button>
              {poll.candidates.reduce((s, c) => s + c.votes, 0) === 0 &&
                (isDraft || isArchived) && (
                  <button
                    type="button"
                    disabled={!deleteAck || busy}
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

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-ink-secondary">{label}</span>
      {children}
    </label>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-card border border-line-subtle bg-surface p-3.5 text-center">
      <div className="text-[11px] text-ink-muted">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums text-ink-primary">
        {value}
      </div>
    </div>
  );
}
