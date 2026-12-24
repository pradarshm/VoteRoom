import React from "react";

interface VoteRoomLogoProps {
  name?: string;
  compact?: boolean;
}

export function VoteRoomLogo({ name = "VoteRoom", compact = false }: VoteRoomLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="2"
          y="4"
          width="28"
          height="24"
          rx="7"
          className="fill-accent/15 stroke-accent"
          strokeWidth="1.75"
        />
        <path
          d="M9.5 16.5L14 21L22.5 11.5"
          className="stroke-accent"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          x="10"
          y="4"
          width="12"
          height="2.4"
          rx="1.2"
          className="fill-live"
        />
      </svg>
      {!compact && (
        <span className="text-[17px] font-bold tracking-tight text-ink-primary">
          {name}
        </span>
      )}
    </span>
  );
}
