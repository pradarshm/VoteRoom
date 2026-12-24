import { redirect } from "next/navigation";
import { requireFullAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { MfaManager } from "@/components/admin/MfaManager";

export const dynamic = "force-dynamic";

export default async function AdminSecurityPage() {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      adminRole={admin.role}
      mfaEnabled={admin.mfaEnabled}
    >
      <div className="max-w-3xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink-primary">Security & MFA</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Protect this private admin panel with TOTP multi-factor authentication and single-use recovery codes.
          </p>
        </div>
        <MfaManager mfaEnabled={admin.mfaEnabled} />
      </div>
    </AdminShell>
  );
}
