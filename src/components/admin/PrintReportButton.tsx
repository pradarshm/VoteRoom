"use client";

import React from "react";
import { Printer } from "lucide-react";

export function PrintReportButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
    >
      <Printer className="h-4 w-4" />
      Print / Save as PDF
    </button>
  );
}
