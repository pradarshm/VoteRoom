import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireFullAdmin } from "@/lib/auth";
import { getDbNow } from "@/lib/polls";
import { getShowDemoPolls } from "@/lib/settings";
import { getEffectivePollStatus } from "@/lib/tally";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminDashboard } from "@/components/admin/AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  const [dbNow, showDemoPolls] = await Promise.all([
    getDbNow(),
    getShowDemoPolls(),
  ]);
  const polls = await prisma.poll.findMany({
    orderBy: [{ updatedAt: "desc" }],
    include: {
      _count: {
        select: {
          candidates: true,
          ballots: true,
          opinions: { where: { moderationState: "PENDING" } },
          invitations: true,
        },
      },
      metricEvents: { select: { eventType: true, count: true } },
    },
  });

  const serialized = polls.map((p) => {
    const metrics: Record<string, number> = {};
    for (const m of p.metricEvents) {
      metrics[m.eventType] = (metrics[m.eventType] || 0) + m.count;
    }
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      status: p.status,
      effectiveStatus: getEffectivePollStatus(p, dbNow),
      votingMode: p.votingMode,
      resultVisibility: p.resultVisibility,
      activityMode: p.activityMode,
      opinionMode: p.opinionMode,
      isFeatured: p.isFeatured,
      startsAt: p.startsAt.toISOString(),
      endsAt: p.endsAt.toISOString(),
      timezone: p.timezone,
      candidateCount: p._count.candidates,
      totalVotes: p._count.ballots,
      pendingOpinions: p._count.opinions,
      invitationCount: p._count.invitations,
      metrics,
    };
  });

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      adminRole={admin.role}
      mfaEnabled={admin.mfaEnabled}
    >
      <AdminDashboard
        initialPolls={serialized}
        initialShowDemoPolls={showDemoPolls}
      />
    </AdminShell>
  );
}
