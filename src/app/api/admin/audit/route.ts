import { prisma } from "@/lib/db";
import { requireFullAdmin } from "@/lib/auth";
import { jsonNoStore } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = await requireFullAdmin();
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const url = new URL(request.url);
  const pollId = url.searchParams.get("pollId") || undefined;

  const logs = await prisma.adminAuditLog.findMany({
    where: pollId ? { pollId } : undefined,
    orderBy: [{ createdAt: "desc" }],
    take: 150,
    include: {
      admin: { select: { name: true, email: true, role: true } },
      poll: { select: { title: true, slug: true } },
    },
  });

  return jsonNoStore({
    logs: logs.map((l) => ({
      id: l.id,
      action: l.action,
      reason: l.reason,
      changes: l.changesJson,
      createdAt: l.createdAt.toISOString(),
      admin: l.admin
        ? { name: l.admin.name, email: l.admin.email, role: l.admin.role }
        : { name: "System", email: "", role: "OWNER" },
      poll: l.poll ? { title: l.poll.title, slug: l.poll.slug } : null,
    })),
  });
}
