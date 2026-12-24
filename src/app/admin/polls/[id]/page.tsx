import { redirect } from "next/navigation";
import { requireFullAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { PollEditorClient } from "@/components/admin/PollEditorClient";

export const dynamic = "force-dynamic";

export default async function AdminPollDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  const { id } = await context.params;

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      adminRole={admin.role}
      mfaEnabled={admin.mfaEnabled}
    >
      <PollEditorClient pollId={id} />
    </AdminShell>
  );
}
