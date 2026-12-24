"use client";

import React from "react";
import { AlertCircle } from "lucide-react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-center">
      <AlertCircle className="h-10 w-10 text-danger" />
      <h1 className="mt-4 text-xl font-bold text-ink-primary">
        Something went wrong
      </h1>
      <p className="mt-2 max-w-md text-sm text-ink-secondary">
        An unexpected error occurred while loading this page. Your vote was not affected.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink hover:bg-accent-hover"
      >
        Try again
      </button>
    </div>
  );
}
