"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  MessageSquareText,
  ShieldAlert,
  X,
} from "lucide-react";
import type { Dictionary, Locale } from "@/lib/i18n/types";
import { formatTemplate, pickLocalized } from "@/lib/i18n";
import type { PublicCandidateDTO, PublicPollSnapshotDTO } from "@/lib/polls";
import { APP_CONFIG } from "@/lib/config";
import { TurnstileWidget } from "@/components/TurnstileWidget";

interface ConfirmationDialogProps {
  open: boolean;
  candidate: PublicCandidateDTO | null;
  snapshot: PublicPollSnapshotDTO;
  locale: Locale;
  dict: Dictionary;
  theme: "dark" | "light";
  idempotencyKey: string;
  cookiesBlocked?: boolean;
  onCancel: () => void;
  onChangeChoice: () => void;
  onSuccess: (candidate: PublicCandidateDTO) => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

function mapErrorCode(
  code: string,
  dict: Dictionary,
  retryAfterSeconds?: number
): string {
  switch (code) {
    case "DUPLICATE_IP":
      return dict.errors.duplicateIp;
    case "DUPLICATE_DEVICE":
      return dict.errors.duplicateDevice;
    case "DEVICE_CREDENTIAL_REQUIRED":
      return dict.errors.deviceCredentialRequired;
    case "INVALID_DEVICE_CREDENTIAL":
      return dict.errors.invalidDeviceCredential;
    case "DUPLICATE_INVITATION":
      return dict.errors.duplicateInvitation;
    case "INVALID_INVITATION":
      return dict.errors.invalidInvitation;
    case "EXPIRED_INVITATION":
      return dict.errors.expiredInvitation;
    case "REVOKED_INVITATION":
      return dict.errors.revokedInvitation;
    case "INVITATION_REQUIRED":
      return dict.errors.invitationRequired;
    case "POLL_PAUSED":
      return dict.errors.pollPaused;
    case "POLL_CLOSED":
      return dict.errors.pollClosed;
    case "POLL_NOT_STARTED":
      return dict.errors.pollNotStarted;
    case "POLL_ARCHIVED":
      return dict.errors.pollArchived;
    case "POLL_NOT_FOUND":
      return dict.errors.pollUnavailable;
    case "VERIFICATION_REQUIRED":
      return dict.errors.verificationRequired;
    case "VERIFICATION_FAILED":
      return dict.errors.verificationFailed;
    case "VERIFICATION_EXPIRED":
      return dict.errors.verificationExpired;
    case "VERIFICATION_OUTAGE":
      return dict.errors.verificationOutage;
    case "RATE_LIMITED":
      return formatTemplate(dict.errors.rateLimited, {
        seconds: retryAfterSeconds ?? 15,
      });
    case "OPINION_TOO_LONG":
      return dict.errors.opinionTooLong;
    case "CONFLICT_REPLAY":
      return dict.errors.conflictReplay;
    case "IP_UNAVAILABLE":
      return dict.errors.ipUnavailable;
    case "INVALID_CANDIDATE":
      return dict.errors.invalidCandidate;
    default:
      return dict.errors.generic;
  }
}

export function ConfirmationDialog({
  open,
  candidate,
  snapshot,
  locale,
  dict,
  theme,
  idempotencyKey,
  cookiesBlocked = false,
  onCancel,
  onChangeChoice,
  onSuccess,
  returnFocusRef,
}: ConfirmationDialogProps) {
  const [invitationCode, setInvitationCode] = useState("");
  const [opinion, setOpinion] = useState("");
  const [publicConsent, setPublicConsent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [phase, setPhase] = useState<
    "ready" | "submitting" | "checking" | "success"
  >("ready");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [submittedCandidate, setSubmittedCandidate] =
    useState<PublicCandidateDTO | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const doneBtnRef = useRef<HTMLButtonElement>(null);
  const isSendingRef = useRef(false);

  // Reset transient inputs when dialog opens for a new candidate confirmation.
  useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setErrorCode(null);
    setPhase("ready");
    isSendingRef.current = false;
    requestAnimationFrame(() => closeBtnRef.current?.focus());
  }, [open, candidate?.id]);

  // Keep focus trapped cleanly inside modal and restore on close.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase !== "submitting") {
        e.preventDefault();
        if (phase === "success") {
          onCancel();
        } else {
          onCancel();
        }
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    const returnEl = returnFocusRef?.current;
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      requestAnimationFrame(() => returnEl?.focus());
    };
  }, [open, phase, onCancel, returnFocusRef]);

  useEffect(() => {
    if (phase === "success") {
      requestAnimationFrame(() => doneBtnRef.current?.focus());
    }
  }, [phase]);

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  const handleTurnstileExpired = useCallback(() => {
    setTurnstileToken("");
    setErrorCode("VERIFICATION_EXPIRED");
    setErrorMessage(dict.errors.verificationExpired);
  }, [dict.errors.verificationExpired]);

  const handleTurnstileError = useCallback(() => {
    setTurnstileToken("");
    setErrorCode("VERIFICATION_OUTAGE");
    setErrorMessage(dict.errors.verificationOutage);
  }, [dict.errors.verificationOutage]);

  if (!open || (!candidate && phase !== "success")) return null;

  const activeCandidate = submittedCandidate || candidate;
  const candidateName = activeCandidate
    ? pickLocalized(locale, activeCandidate.name, activeCandidate.nameHi)
    : "";
  const isInvitationMode = snapshot.poll.votingMode === "INVITATION";
  const isDeviceMode = snapshot.poll.votingMode === "DEVICE_BROWSER";
  const showOpinion = snapshot.poll.opinionMode !== "DISABLED";
  const isModeratedPublic = snapshot.poll.opinionMode === "MODERATED_PUBLIC";
  const charsLeft = APP_CONFIG.maxOpinionLength - opinion.length;

  const executeSubmit = async (isRecoveryRetry = false) => {
    if (!activeCandidate || isSendingRef.current) return;
    setErrorMessage(null);
    setErrorCode(null);

    if (isDeviceMode && cookiesBlocked) {
      setErrorMessage(dict.errors.deviceCredentialRequired);
      setErrorCode("DEVICE_CREDENTIAL_REQUIRED");
      return;
    }

    if (isInvitationMode && !invitationCode.trim()) {
      setErrorMessage(dict.errors.invitationRequired);
      setErrorCode("INVITATION_REQUIRED");
      return;
    }

    if (opinion.length > APP_CONFIG.maxOpinionLength) {
      setErrorMessage(dict.errors.opinionTooLong);
      setErrorCode("OPINION_TOO_LONG");
      return;
    }

    if (
      !isRecoveryRetry &&
      snapshot.turnstile.enabled &&
      !turnstileToken
    ) {
      setErrorMessage(dict.errors.verificationRequired);
      setErrorCode("VERIFICATION_REQUIRED");
      return;
    }

    isSendingRef.current = true;
    setPhase(isRecoveryRetry ? "checking" : "submitting");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch(
        `/api/polls/${encodeURIComponent(snapshot.poll.slug)}/vote`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          signal: controller.signal,
          body: JSON.stringify({
            candidateId: activeCandidate.id,
            idempotencyKey,
            opinion: showOpinion ? opinion : "",
            publicConsent: isModeratedPublic ? publicConsent : false,
            invitationCode: isInvitationMode ? invitationCode.trim() : "",
            turnstileToken,
          }),
        }
      );

      const data = (await response.json().catch(() => ({}))) as {
        accepted?: boolean;
        replay?: boolean;
        error?: string;
        retryAfterSeconds?: number;
      };

      if (response.ok && data.accepted) {
        setSubmittedCandidate(activeCandidate);
        setPhase("success");
        onSuccess(activeCandidate);
        return;
      }

      const code = data.error || "GENERIC";
      setErrorCode(code);
      setErrorMessage(mapErrorCode(code, dict, data.retryAfterSeconds));
      setPhase("ready");

      // Refresh single-use verification widget when token failed/expired while keeping idempotencyKey.
      if (
        code === "VERIFICATION_FAILED" ||
        code === "VERIFICATION_EXPIRED" ||
        code === "VERIFICATION_OUTAGE"
      ) {
        setTurnstileToken("");
        setTurnstileResetNonce((n) => n + 1);
      }
    } catch {
      // Dropped connection after send: preserve idempotencyKey and let user verify outcome safely!
      setPhase("checking");
      setErrorCode("NETWORK_ERROR");
      setErrorMessage(dict.confirm.checkingSaved);
    } finally {
      clearTimeout(timeout);
      isSendingRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vr-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== "submitting") {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[92dvh] w-full animate-sheet-up flex-col overflow-hidden rounded-t-[20px] border border-line-strong bg-surface shadow-sheet sm:max-w-lg sm:animate-modal-in sm:rounded-sheet"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
          <h2
            id="vr-confirm-title"
            className="text-lg font-semibold text-ink-primary"
          >
            {phase === "success" ? dict.confirm.successTitle : dict.confirm.title}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            disabled={phase === "submitting"}
            onClick={onCancel}
            aria-label={dict.share.close}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line-subtle text-ink-secondary transition hover:border-line-strong hover:bg-surface-elevated hover:text-ink-primary disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body (stays usable above mobile keyboard!) */}
        <div className="overflow-y-auto px-5 py-4">
          {phase === "success" ? (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3 rounded-card border border-live/35 bg-live/10 p-4">
                <CheckCircle2 className="h-8 w-8 shrink-0 text-live" />
                <div>
                  <p className="text-sm font-semibold text-ink-primary">
                    {dict.confirm.confirmedOnServer}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                    {dict.confirm.successBody}
                  </p>
                </div>
              </div>

              {activeCandidate && (
                <div className="rounded-card border border-line-subtle bg-surface-muted p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    {dict.confirm.successSelectionLabel}
                  </p>
                  <div className="mt-2.5 flex items-center gap-3.5">
                    {activeCandidate.photoKey ? (
                      <img
                        src={`/api/media/${activeCandidate.photoKey}`}
                        alt={candidateName}
                        className="h-14 w-14 shrink-0 rounded-xl border border-line-subtle object-cover"
                        style={{
                          objectPosition: `${activeCandidate.photoFocalX}% ${activeCandidate.photoFocalY}%`,
                        }}
                      />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface-elevated text-lg font-bold text-accent">
                        {candidateName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-ink-primary">
                        {candidateName}
                      </p>
                      <p className="mt-0.5 text-xs text-live">
                        {dict.poll.alreadyVotedLabel}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <p className="text-xs leading-relaxed text-ink-muted">
                {dict.confirm.successReceiptNote}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Selected candidate summary */}
              {activeCandidate && (
                <div className="flex items-center justify-between gap-3 rounded-card border border-accent/35 bg-accent/10 p-3.5">
                  <div className="flex min-w-0 items-center gap-3.5">
                    {activeCandidate.photoKey ? (
                      <img
                        src={`/api/media/${activeCandidate.photoKey}`}
                        alt={candidateName}
                        className="h-14 w-14 shrink-0 rounded-xl border border-line-strong object-cover"
                        style={{
                          objectPosition: `${activeCandidate.photoFocalX}% ${activeCandidate.photoFocalY}%`,
                        }}
                      />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface-elevated text-lg font-bold text-accent">
                        {candidateName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                        {dict.poll.selectedLabel}
                      </p>
                      <p className="break-words text-base font-semibold text-ink-primary">
                        {candidateName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={phase === "submitting"}
                    onClick={onChangeChoice}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-xs font-medium text-ink-primary transition hover:border-accent disabled:opacity-50"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    <span>{dict.confirm.changeChoice}</span>
                  </button>
                </div>
              )}

              {/* Invitation code input (INVITATION mode only) */}
              {isInvitationMode && (
                <div>
                  <label
                    htmlFor="vr-invitation-code"
                    className="flex items-center gap-1.5 text-sm font-medium text-ink-primary"
                  >
                    <KeyRound className="h-4 w-4 text-accent" />
                    <span>{dict.confirm.invitationLabel}</span>
                  </label>
                  <input
                    id="vr-invitation-code"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={invitationCode}
                    onChange={(e) => setInvitationCode(e.target.value.toUpperCase())}
                    placeholder={dict.confirm.invitationPlaceholder}
                    className="mt-1.5 min-h-[44px] w-full rounded-control border border-line-strong bg-surface-muted px-3.5 font-mono text-sm tracking-wider text-ink-primary placeholder:text-ink-muted/70 focus:border-accent"
                  />
                  <p className="mt-1.5 text-xs text-ink-muted">
                    {dict.confirm.invitationHint}
                  </p>
                </div>
              )}

              {/* Optional opinion (independent table, never linked to candidate!) */}
              {showOpinion && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="vr-opinion"
                      className="flex items-center gap-1.5 text-sm font-medium text-ink-primary"
                    >
                      <MessageSquareText className="h-4 w-4 text-accent" />
                      <span>{dict.confirm.opinionLabel}</span>
                    </label>
                    <span
                      className={`text-xs tabular-nums ${
                        charsLeft < 0
                          ? "font-semibold text-danger"
                          : charsLeft < 60
                            ? "text-warning"
                            : "text-ink-muted"
                      }`}
                    >
                      {charsLeft} {dict.confirm.charsRemaining}
                    </span>
                  </div>
                  <textarea
                    id="vr-opinion"
                    rows={3}
                    maxLength={APP_CONFIG.maxOpinionLength + 1}
                    value={opinion}
                    onChange={(e) => setOpinion(e.target.value)}
                    placeholder={dict.confirm.opinionPlaceholder}
                    className="mt-1.5 w-full resize-y rounded-control border border-line-subtle bg-surface-muted px-3.5 py-2.5 text-sm text-ink-primary placeholder:text-ink-muted/70 focus:border-accent"
                  />
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {isModeratedPublic
                      ? dict.confirm.opinionModeratedPublic
                      : dict.confirm.opinionAdminOnly}{" "}
                    {dict.confirm.opinionPrivacyNote}
                  </p>

                  {isModeratedPublic && (
                    <label className="mt-2.5 flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-control border border-line-subtle bg-surface-muted/60 px-3 py-2.5 text-xs leading-relaxed text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={publicConsent}
                        onChange={(e) => setPublicConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-accent"
                      />
                      <span>{dict.confirm.opinionPublicConsent}</span>
                    </label>
                  )}
                </div>
              )}

              {/* Cloudflare Turnstile check */}
              <TurnstileWidget
                enabled={snapshot.turnstile.enabled}
                mode={snapshot.turnstile.mode}
                siteKey={snapshot.turnstile.siteKey}
                theme={theme}
                label={dict.confirm.verificationLabel}
                retryLabel={dict.confirm.verificationRetry}
                resetNonce={turnstileResetNonce}
                onToken={handleTurnstileToken}
                onExpired={handleTurnstileExpired}
                onError={handleTurnstileError}
              />

              {/* Fairness limits note */}
              <div className="rounded-control border border-line-subtle bg-surface-muted/70 p-3 text-xs leading-relaxed text-ink-muted">
                <p className="font-semibold text-ink-secondary">
                  {dict.confirm.privacyLimitsTitle}
                </p>
                <p className="mt-1">
                  {isInvitationMode
                    ? dict.confirm.privacyLimitsInvite
                    : isDeviceMode
                      ? dict.confirm.privacyLimitsDevice
                      : dict.confirm.privacyLimitsIp}
                </p>
              </div>

              {/* Error or Checking-Saved banner */}
              {(errorMessage || phase === "checking") && (
                <div
                  role="alert"
                  className={`flex items-start gap-2.5 rounded-control border p-3.5 text-sm leading-relaxed ${
                    errorCode === "NETWORK_ERROR" || phase === "checking"
                      ? "border-warning/40 bg-warning/10 text-ink-primary"
                      : "border-danger/45 bg-danger/10 text-ink-primary"
                  }`}
                >
                  {errorCode === "NETWORK_ERROR" || phase === "checking" ? (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
                  )}
                  <div className="space-y-1.5">
                    <p>{errorMessage || dict.confirm.checkingSaved}</p>
                    {errorCode === "NETWORK_ERROR" && (
                      <button
                        type="button"
                        onClick={() => executeSubmit(true)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-warning px-3 text-xs font-semibold text-slate-950"
                      >
                        {dict.confirm.retryCheck}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <p className="text-center text-xs font-semibold text-ink-secondary">
                {dict.confirm.finalNotice}
              </p>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-line-subtle bg-surface-muted/40 px-5 py-3.5">
          {phase === "success" ? (
            <button
              ref={doneBtnRef}
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover sm:w-auto"
            >
              {dict.confirm.successDone}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={phase === "submitting"}
                onClick={onCancel}
                className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-strong bg-surface px-4 text-sm font-medium text-ink-primary transition hover:bg-surface-elevated disabled:opacity-50"
              >
                {dict.confirm.cancel}
              </button>
              <button
                type="button"
                disabled={phase === "submitting" || phase === "checking" || (isDeviceMode && cookiesBlocked)}
                onClick={() => executeSubmit(false)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
              >
                {phase === "submitting" && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                <span>
                  {phase === "submitting"
                    ? dict.confirm.submitting
                    : dict.confirm.submit}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
