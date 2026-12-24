import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireFullAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/i18n";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

export default async function AdminAuditPage() {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  const logs = await prisma.adminAuditLog.findMany({
    orderBy: [{ createdAt: "desc" }],
    take: 150,
    include: {
      admin: { select: { name: true, email: true, role: true } },
      poll: { select: { title: true, slug: true } },
    },
  });

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      adminRole={admin.role}
      mfaEnabled={admin.mfaEnabled}
    >
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink-primary">Audit History</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Append-only log of lifecycle actions, settings updates, moderation, and exports (timestamps in Asia/Kolkata).
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            PostgreSQL triggers block edits and deletions for application roles. Note: a database owner/superuser retains technical ability to alter triggers or tables.
          </p>
        </div>

        <div className="overflow-hidden rounded-card border border-line-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-line-subtle bg-surface-muted text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Time (IST)</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Admin</th>
                  <th className="px-4 py-3 font-semibold">Poll</th>
                  <th className="px-4 py-3 font-semibold">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                      No audit entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id} className="hover:bg-surface-muted/40">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink-secondary">
                        {formatDateTime(l.createdAt, "Asia/Kolkata", "en")}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-accent">
                        {l.action}
                      </td>
                      <td className="px-4 py-3 text-ink-primary">
                        {l.admin ? `${l.admin.name}` : "System"}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {l.poll ? l.poll.slug : "—"}
                      </td>
                      <td className="max-w-sm break-words px-4 py-3 text-ink-secondary">
                        {l.reason && <p className="text-ink-primary">{l.reason}</p>}
                        {l.changesJson && (
                          <code className="mt-0.5 block text-[11px] text-ink-muted">
                            {JSON.stringify(l.changesJson)}
                          </code>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
