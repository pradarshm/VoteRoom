"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { VoteRoomLogo } from "@/components/VoteRoomLogo";

type Step = "password" | "mfa-challenge" | "mfa-enroll" | "recovery-codes";

export default function AdminLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [manualKey, setManualKey] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startEnrollment = async () => {
    const res = await fetch("/api/admin/auth/mfa/enroll", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Could not start MFA enrollment.");
    }
    setQrDataUrl(data.qrDataUrl);
    setManualKey(data.manualKey);
    setStep("mfa-enroll");
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429) {
          setError(
            `Too many login attempts. Retry after ${data.retryAfterSeconds || 60} seconds.`
          );
        } else {
          setError("Invalid email or password.");
        }
        return;
      }

      if (data.needsMfaEnrollment) {
        await startEnrollment();
      } else if (data.needsMfaChallenge) {
        setStep("mfa-challenge");
      } else {
        router.push("/admin");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mfaCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          res.status === 429
            ? `Too many attempts. Wait ${data.retryAfterSeconds || 60}s.`
            : "Invalid authenticator or recovery code."
        );
        return;
      }
      if (Array.isArray(data.recoveryCodes) && data.recoveryCodes.length > 0) {
        setRecoveryCodes(data.recoveryCodes);
        setStep("recovery-codes");
      } else {
        router.push("/admin");
        router.refresh();
      }
    } catch {
      setError("Could not verify MFA code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md rounded-sheet border border-line-strong bg-surface p-6 shadow-sheet sm:p-8">
        <div className="flex items-center justify-between">
          <VoteRoomLogo name="VoteRoom" />
          <span className="rounded-md border border-accent/35 bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent">
            Private Admin
          </span>
        </div>

        {step === "password" && (
          <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-ink-primary">
                Admin sign in
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                Open registration is disabled. Create the first owner locally via{" "}
                <code className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-accent">
                  npm run admin:create
                </code>
                .
              </p>
            </div>

            <div>
              <label htmlFor="admin-email" className="block text-xs font-medium text-ink-secondary">
                Email address
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-control border border-line-subtle bg-surface-muted px-3.5 text-sm text-ink-primary focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-medium text-ink-secondary">
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-control border border-line-subtle bg-surface-muted px-3.5 text-sm text-ink-primary focus:border-accent"
              />
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-control border border-danger/45 bg-danger/10 p-3 text-xs text-ink-primary">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Sign in</span>
            </button>
          </form>
        )}

        {(step === "mfa-challenge" || step === "mfa-enroll") && (
          <form onSubmit={handleMfaVerify} className="mt-6 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-accent" />
              <h1 className="text-lg font-bold text-ink-primary">
                {step === "mfa-enroll" ? "Enroll authenticator MFA" : "Two-factor verification"}
              </h1>
            </div>

            {step === "mfa-enroll" && qrDataUrl && (
              <div className="rounded-card border border-line-subtle bg-surface-muted p-4 text-center">
                <img
                  src={qrDataUrl}
                  alt="MFA authenticator QR code"
                  className="mx-auto h-44 w-44 rounded-lg bg-white p-1.5"
                />
                <p className="mt-2.5 text-xs text-ink-secondary">
                  Scan in Google Authenticator, 1Password, or Authy, or enter manually:
                </p>
                <code className="mt-1.5 inline-block break-all rounded bg-surface px-2.5 py-1 font-mono text-xs text-accent">
                  {manualKey}
                </code>
              </div>
            )}

            <div>
              <label htmlFor="mfa-code" className="block text-xs font-medium text-ink-secondary">
                {step === "mfa-enroll"
                  ? "6-digit code from your authenticator app"
                  : "6-digit TOTP code or single-use recovery code"}
              </label>
              <input
                id="mfa-code"
                type="text"
                required
                autoComplete="one-time-code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="123456"
                className="mt-1.5 min-h-[44px] w-full rounded-control border border-line-subtle bg-surface-muted px-3.5 font-mono text-base tracking-widest text-ink-primary focus:border-accent"
              />
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-control border border-danger/45 bg-danger/10 p-3 text-xs text-ink-primary">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Verify & continue</span>
            </button>
          </form>
        )}

        {step === "recovery-codes" && (
          <div className="mt-6 space-y-4">
            <div className="flex items-center gap-2 text-live">
              <KeyRound className="h-5 w-5" />
              <h1 className="text-lg font-bold text-ink-primary">
                Save your recovery codes
              </h1>
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">
              Each code can be used once if you lose access to your authenticator app. These are shown only once.
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-control border border-line-strong bg-surface-muted p-3 font-mono text-xs text-ink-primary">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded bg-surface px-2.5 py-1.5 text-center">
                  {c}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                router.push("/admin");
                router.refresh();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover"
            >
              I saved these codes — Go to Admin
            </button>
          </div>
        )}

        <div className="mt-6 border-t border-line-subtle pt-4 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to public poll</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
