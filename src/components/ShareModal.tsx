"use client";

import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Share2, X } from "lucide-react";
import type { Dictionary } from "@/lib/i18n/types";

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  canonicalUrl: string;
  pollTitle: string;
  dict: Dictionary;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function ShareModal({
  open,
  onClose,
  canonicalUrl,
  pollTitle,
  dict,
  returnFocusRef,
}: ShareModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    setCopied(false);

    // Generate QR strictly locally (no external image services, no tokens in URL).
    let active = true;
    QRCode.toDataURL(canonicalUrl, {
      width: 240,
      margin: 2,
      color: { dark: "#0B1020", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });

    requestAnimationFrame(() => closeBtnRef.current?.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const returnEl = returnFocusRef?.current;
    return () => {
      active = false;
      window.removeEventListener("keydown", onKeyDown);
      requestAnimationFrame(() => returnEl?.focus());
    };
  }, [open, canonicalUrl, onClose, returnFocusRef]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const input = document.getElementById("vr-share-url") as HTMLInputElement | null;
      if (input) {
        input.select();
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    }
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({ title: pollTitle, url: canonicalUrl });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vr-share-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md animate-modal-in rounded-sheet border border-line-strong bg-surface p-5 shadow-sheet">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="vr-share-title"
              className="text-lg font-semibold text-ink-primary"
            >
              {dict.share.title}
            </h2>
            <p className="mt-1 text-sm text-ink-secondary">
              {dict.share.subtitle}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={dict.share.close}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line-subtle text-ink-secondary transition hover:border-line-strong hover:bg-surface-elevated hover:text-ink-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-card border border-line-subtle bg-surface-muted p-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={dict.share.qrHint}
              className="h-44 w-44 rounded-xl bg-white p-1.5"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-surface text-xs text-ink-muted">
              QR
            </div>
          )}
          <p className="mt-2.5 text-center text-xs text-ink-muted">
            {dict.share.qrHint}
          </p>
        </div>

        <div className="mt-4">
          <label htmlFor="vr-share-url" className="sr-only">
            Poll link
          </label>
          <input
            id="vr-share-url"
            type="text"
            readOnly
            value={canonicalUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-control border border-line-subtle bg-surface-muted px-3 py-2.5 text-xs text-ink-primary sm:text-sm"
          />
        </div>

        <div className="mt-3 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? dict.share.copied : dict.share.copyLink}</span>
          </button>
          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border border-line-strong bg-surface-elevated px-4 text-sm font-medium text-ink-primary transition hover:border-accent"
            >
              <Share2 className="h-4 w-4" />
              <span>{dict.share.nativeShare}</span>
            </button>
          )}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          {dict.share.noTokensNote}
        </p>
      </div>
    </div>
  );
}
