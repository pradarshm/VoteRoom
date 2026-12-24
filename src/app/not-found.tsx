import Link from "next/link";
import { VoteRoomLogo } from "@/components/VoteRoomLogo";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-center">
      <VoteRoomLogo name="VoteRoom" />
      <h1 className="mt-6 text-2xl font-bold text-ink-primary">Poll not found</h1>
      <p className="mt-2 max-w-md text-sm text-ink-secondary">
        This poll link may be incorrect, still in draft, or no longer available.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink hover:bg-accent-hover"
      >
        Go to featured poll
      </Link>
    </div>
  );
}
