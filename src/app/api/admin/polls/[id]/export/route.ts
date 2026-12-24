import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { getDbNow } from "@/lib/polls";
import { computeTally, getEffectivePollStatus } from "@/lib/tally";
import { escapeCsvCell } from "@/lib/http";
import { getVotingModeDisplayLabel } from "@/lib/config";
import { formatDateTime } from "@/lib/i18n";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aggregate CSV export:
 * - Strictly excludes voter identifiers, IP/HMAC keys, invitation codes, opinions, and secrets.
 * - Prevents spreadsheet formula injection via escapeCsvCell().
 * - Records an append-only audit log entry.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { id },
    include: { candidates: { orderBy: { sortOrder: "asc" } } },
  });

  if (!poll) {
    return NextResponse.json({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const dbNow = await getDbNow();
  const effectiveStatus = getEffectivePollStatus(poll, dbNow);
  const isClosed = effectiveStatus === "CLOSED" || effectiveStatus === "ARCHIVED";

  const groupedCounts = await prisma.ballot.groupBy({
    by: ["candidateId"],
    where: { pollId: poll.id },
    _count: { id: true },
  });

  const countMap = new Map<string, number>();
  for (const row of groupedCounts) countMap.set(row.candidateId, row._count.id);

  const tally = computeTally(
    poll.candidates.map((c) => ({
      id: c.id,
      name: c.name,
      votes: countMap.get(c.id) || 0,
      sortOrder: c.sortOrder,
    })),
    { isClosed }
  );

  const candidateById = new Map(poll.candidates.map((c) => [c.id, c]));
  const outcomeLabel = !tally.hasVotes
    ? "No votes cast"
    : isClosed
      ? tally.isTieForLead
        ? `Tie (${tally.winnerIds.map((wid) => candidateById.get(wid)?.name || "").join(" / ")})`
        : `Winner: ${candidateById.get(tally.winnerIds[0])?.name || ""}`
      : tally.isTieForLead
        ? "Currently tied for lead"
        : `Leading: ${candidateById.get(tally.leaderIds[0])?.name || ""}`;

  const lines: string[] = [
    ["Field", "Value"].map(escapeCsvCell).join(","),
    ["Poll Title", poll.title].map(escapeCsvCell).join(","),
    ["Slug", poll.slug].map(escapeCsvCell).join(","),
    ["Status", effectiveStatus].map(escapeCsvCell).join(","),
    ["Voting Rule", getVotingModeDisplayLabel(poll.votingMode)].map(escapeCsvCell).join(","),
    ["Timezone", poll.timezone].map(escapeCsvCell).join(","),
    ["Opens At", formatDateTime(poll.startsAt, poll.timezone, "en")].map(escapeCsvCell).join(","),
    ["Close Date", formatDateTime(poll.closedAt || poll.endsAt, poll.timezone, "en")].map(escapeCsvCell).join(","),
    ["Generated At", formatDateTime(dbNow, poll.timezone, "en")].map(escapeCsvCell).join(","),
    ["Total Accepted Ballots", tally.totalVotes].map(escapeCsvCell).join(","),
    ["Outcome", outcomeLabel].map(escapeCsvCell).join(","),
    ["Rounding Sum (%)", `${tally.percentageSum.toFixed(1)}%`].map(escapeCsvCell).join(","),
    "",
    ["Rank", "Candidate", "Accepted Votes", "Percentage", "Tied", "Winner"].map(escapeCsvCell).join(","),
  ];

  for (const row of tally.leaderboard) {
    const c = candidateById.get(row.id);
    lines.push(
      [
        row.rank || "-",
        c?.name || "",
        row.votes,
        row.percentageLabel,
        row.isTied ? "Yes" : "No",
        row.isWinner ? "Yes" : "No",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: poll.id,
    action: "POLL_EXPORT_CSV",
    changes: { totalVotes: tally.totalVotes, status: effectiveStatus },
  });

  const safeSlug = poll.slug.replace(/[^a-z0-9-]/gi, "");
  return new NextResponse(lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="voteroom-${safeSlug}-results.csv"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
