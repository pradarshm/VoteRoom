"use client";

import React, { useState } from "react";
import { CheckCircle2, KeyRound, Loader2, ShieldCheck } from "lucide-react";

interface MfaManagerProps {
  mfaEnabled: boolean;
}

export function MfaManager({ mfaEnabled: initialEnabled }: MfaManagerProps) {
  const [mfaEnabled, setMfaEnabled] = useState(initialEnabled);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [manualKey, setManualKey] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/auth/mfa/enroll", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to start enrollment.");
        return;
      }
      setQrDataUrl(data.qrDataUrl);
      setManualKey(data.manualKey);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError("Invalid 6-digit code. Please check your authenticator clock.");
        return;
      }
      setMfaEnabled(true);
      setQrDataUrl("");
      setCode("");
      if (data.recoveryCodes) {
        setRecoveryCodes(data.recoveryCodes);
      }
      setMessage("Two-factor authentication is now enabled.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-card border border-line-subtle bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink-primary">
                Authenticator App (TOTP)
              </h2>
              <p className="text-xs text-ink-secondary">
                Mandatory in production builds. Works with Google Authenticator, 1Password, and Authy.
              </p>
            </div>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              mfaEnabled
                ? "border-live/35 bg-live/10 text-live"
                : "border-warning/35 bg-warning/10 text-warning"
            }`}
          >
            {mfaEnabled ? "Enabled" : "Not enrolled"}
          </span>
        </div>

        {!qrDataUrl && !mfaEnabled && (
          <button
            type="button"
            disabled={loading}
            onClick={handleStart}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink hover:bg-accent-hover"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Set up MFA now</span>
          </button>
        )}

        {qrDataUrl && (
          <form onSubmit={handleVerify} className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="rounded-control border border-line-subtle bg-surface-muted p-4 text-center">
              <img
                src={qrDataUrl}
                alt="MFA QR Code"
                className="mx-auto h-44 w-44 rounded-lg bg-white p-1.5"
              />
              <code className="mt-2 inline-block break-all rounded bg-surface px-2 py-1 font-mono text-xs text-accent">
                {manualKey}
              </code>
            </div>
            <div className="flex flex-col justify-center space-y-3">
              <label htmlFor="sec-mfa-code" className="text-xs font-medium text-ink-secondary">
                Enter the 6-digit code shown in your app
              </label>
              <input
                id="sec-mfa-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="min-h-[44px] rounded-control border border-line-subtle bg-surface-muted px-3.5 font-mono text-base tracking-widest text-ink-primary"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink hover:bg-accent-hover"
              >
                Verify & Enable MFA
              </button>
            </div>
          </form>
        )}

        {message && (
          <p className="mt-4 flex items-center gap-2 text-sm text-live">
            <CheckCircle2 className="h-4 w-4" />
            {message}
          </p>
        )}
        {error && <p className="mt-4 text-sm text-danger">{error}</p>}
      </div>

      {recoveryCodes.length > 0 && (
        <div className="rounded-card border border-warning/40 bg-warning/10 p-5">
          <div className="flex items-center gap-2 text-warning">
            <KeyRound className="h-5 w-5" />
            <h3 className="text-sm font-semibold text-ink-primary">
              One-time recovery codes (store offline)
            </h3>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">
            {recoveryCodes.map((c) => (
              <div
                key={c}
                className="rounded-lg border border-line-subtle bg-surface px-3 py-2 text-center text-ink-primary"
              >
                {c}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
