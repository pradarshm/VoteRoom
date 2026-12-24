"use client";

import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: "dark" | "light" | "auto";
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  enabled: boolean;
  mode: "disabled" | "test" | "live";
  siteKey: string | null;
  theme: "dark" | "light";
  label: string;
  retryLabel: string;
  resetNonce: number;
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: () => void;
}

export function TurnstileWidget({
  enabled,
  mode,
  siteKey,
  theme,
  label,
  retryLabel,
  resetNonce,
  onToken,
  onExpired,
  onError,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [status, setStatus] = useState<"idle" | "ready" | "error">("idle");

  useEffect(() => {
    if (!enabled) {
      onToken("");
      return;
    }

    // In local dev test mode, provide a clean local interactive challenge
    // without requiring external network calls to Cloudflare.
    if (mode === "test") {
      setStatus("ready");
      onToken("test-valid-token");
      return;
    }

    if (!siteKey) {
      setStatus("error");
      onError();
      return;
    }

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action: "vote",
        theme,
        callback: (token) => {
          setStatus("ready");
          onToken(token);
        },
        "expired-callback": () => {
          setStatus("idle");
          onExpired();
        },
        "error-callback": () => {
          setStatus("error");
          onError();
        },
      });
    };

    const existingScript = document.getElementById("vr-turnstile-script");
    if (window.turnstile) {
      renderWidget();
    } else if (!existingScript) {
      const script = document.createElement("script");
      script.id = "vr-turnstile-script";
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      script.onerror = () => {
        if (!cancelled) {
          setStatus("error");
          onError();
        }
      };
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener("load", renderWidget, { once: true });
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [enabled, mode, siteKey, theme, resetNonce, onToken, onExpired, onError]);

  if (!enabled) return null;

  return (
    <div className="rounded-control border border-line-subtle bg-surface-muted p-3">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-accent" />
          {label}
        </span>
        {mode === "live" && (
          <button
            type="button"
            onClick={() => {
              if (widgetIdRef.current && window.turnstile) {
                window.turnstile.reset(widgetIdRef.current);
              }
              onExpired();
            }}
            className="inline-flex items-center gap-1 text-accent hover:underline"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {retryLabel}
          </button>
        )}
      </div>

      {mode === "test" ? (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-live/30 bg-live/10 px-3 py-2 text-xs text-ink-primary">
          <ShieldCheck className="h-4 w-4 shrink-0 text-live" />
          <span>Local development verification check ready (disabled in production builds).</span>
        </div>
      ) : (
        <div className="mt-2 min-h-[65px]">
          <div ref={containerRef} />
          {status === "error" && (
            <p className="mt-2 text-xs text-danger">
              Verification widget could not load. Please retry.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
