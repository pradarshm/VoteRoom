import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { getDbNow } from "@/lib/polls";
import { computeTally, getEffectivePollStatus } from "@/lib/tally";
import { formatDateTime } from "@/lib/i18n";
import { getVotingModeDisplayLabel } from "@/lib/config";
import { VoteRoomLogo } from "@/components/VoteRoomLogo";
import { PrintReportButton } from "@/components/admin/PrintReportButton";

export const dynamic = "force-dynamic";

export default async function AdminPollReportPage(context: {
  params: Promise<{ id: string }>;
}) {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { id },
    include: { candidates: { orderBy: { sortOrder: "asc" } } },
  });
  if (!poll) notFound();

  const dbNow = await getDbNow();
  const effectiveStatus = getEffectivePollStatus(poll, dbNow);
  const isClosed = effectiveStatus === "CLOSED" || effectiveStatus === "ARCHIVED";

  const grouped = await prisma.ballot.groupBy({
    by: ["candidateId"],
    where: { pollId: poll.id },
    _count: { id: true },
  });
  const countMap = new Map<string, number>();
  for (const row of grouped) countMap.set(row.candidateId, row._count.id);

  const tally = computeTally(
    poll.candidates.map((c) => ({
      id: c.id,
      name: c.name,
      votes: countMap.get(c.id) || 0,
      sortOrder: c.sortOrder,
    })),
    { isClosed }
  );

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: poll.id,
    action: "POLL_REPORT_VIEWED",
    changes: { totalVotes: tally.totalVotes, status: effectiveStatus },
  });

  const candidateById = new Map(poll.candidates.map((c) => [c.id, c]));
  const outcome = !tally.hasVotes
    ? "No votes recorded"
    : isClosed
      ? tally.isTieForLead
        ? `Joint Winners (Tie): ${tally.winnerIds.map((wid) => candidateById.get(wid)?.name || "").join(" & ")}`
        : `Winner: ${candidateById.get(tally.winnerIds[0])?.name || ""}`
      : tally.isTieForLead
        ? `Currently Tied for Lead: ${tally.leaderIds.map((lid) => candidateById.get(lid)?.name || "").join(" & ")}`
        : `Current Leader: ${candidateById.get(tally.leaderIds[0])?.name || ""}`;

  return (
    <div className="min-h-screen bg-canvas px-4 py-8 text-ink-primary">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <Link
            href={`/admin/polls/${poll.id}`}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:text-ink-primary"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to poll
          </Link>
          <div className="flex items-center gap-2">
            <a
              href={`/api/admin/polls/${poll.id}/export`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-strong bg-surface-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-accent"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>
            <PrintReportButton />
          </div>
        </div>

        <article className="print-card rounded-card border border-line-strong bg-surface p-6 shadow-card sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line-subtle pb-5">
            <VoteRoomLogo name="VoteRoom" />
            <div className="text-right text-xs text-ink-muted">
              <p className="font-semibold uppercase tracking-wider text-accent">
                Aggregate Results Report
              </p>
              <p className="mt-0.5 tabular-nums">
                Generated {formatDateTime(dbNow, poll.timezone, "en")} ({poll.timezone})
              </p>
            </div>
          </div>

          <h1 className="mt-6 text-2xl font-bold text-ink-primary">{poll.title}</h1>
          {poll.description && (
            <p className="mt-2 text-sm text-ink-secondary">{poll.description}</p>
          )}

          <dl className="mt-6 grid grid-cols-1 gap-4 rounded-control border border-line-subtle bg-surface-muted p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-ink-muted">Status</dt>
              <dd className="mt-1 font-semibold text-ink-primary">{effectiveStatus}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Voting Rule</dt>
              <dd className="mt-1 font-semibold text-ink-primary">
                {getVotingModeDisplayLabel(poll.votingMode)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Total Accepted Ballots</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-ink-primary">
                {tally.totalVotes}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Opens ({poll.timezone})</dt>
              <dd className="mt-1 font-medium tabular-nums text-ink-primary">
                {formatDateTime(poll.startsAt, poll.timezone, "en")}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Close Date ({poll.timezone})</dt>
              <dd className="mt-1 font-medium tabular-nums text-ink-primary">
                {formatDateTime(poll.closedAt || poll.endsAt, poll.timezone, "en")}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Outcome</dt>
              <dd className="mt-1 font-semibold text-accent">{outcome}</dd>
            </div>
          </dl>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line-strong text-xs text-ink-muted">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Rank</th>
                  <th className="py-2.5 pr-4 font-semibold">Candidate</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Accepted Votes</th>
                  <th className="py-2.5 text-right font-semibold">Percentage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle tabular-nums">
                {tally.leaderboard.map((row) => {
                  const c = candidateById.get(row.id);
                  return (
                    <tr key={row.id}>
                      <td className="py-3 pr-4 font-semibold text-ink-secondary">
                        {row.rank ? `#${row.rank}` : "—"}
                        {row.isTied ? " (Tie)" : ""}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-ink-primary">
                        {c?.name}
                        {row.isWinner && (
                          <span className="ml-2 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                            Winner
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-medium text-ink-primary">
                        {row.votes}
                      </td>
                      <td className="py-3 text-right font-semibold text-ink-primary">
                        {row.percentageLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-6 border-t border-line-subtle pt-4 text-[11px] leading-relaxed text-ink-muted">
            <p>
              Percentages are rounded to one decimal place (100 × candidate votes ÷ total).
              {tally.hasRoundingDifference
                ? ` Displayed sum equals ${tally.percentageSum.toFixed(1)}% due to rounding.`
                : ""}
            </p>
            <p className="mt-1">
              Privacy note: This report contains aggregate totals only. Voter identifiers, IP keys,
              invitation codes, opinions, and secrets are intentionally excluded. VoteRoom supports
              informal opinion polls and community contests, not certified statutory elections.
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}
