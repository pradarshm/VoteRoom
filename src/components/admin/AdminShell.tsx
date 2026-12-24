"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ExternalLink,
  History,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { VoteRoomLogo } from "@/components/VoteRoomLogo";

interface AdminShellProps {
  adminName: string;
  adminEmail: string;
  adminRole: string;
  mfaEnabled: boolean;
  children: React.ReactNode;
}

export function AdminShell({
  adminName,
  adminEmail,
  adminRole,
  mfaEnabled,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const navItems = [
    { href: "/admin", label: "Overview", icon: LayoutDashboard },
    { href: "/admin/audit", label: "Audit Log", icon: History },
    { href: "/admin/security", label: "Security & MFA", icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <header className="no-print sticky top-0 z-30 border-b border-line-subtle bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/admin" className="inline-flex items-center gap-2">
              <VoteRoomLogo name="VoteRoom" />
              <span className="rounded-md border border-accent/35 bg-accent/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent">
                Admin
              </span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Admin navigation">
              {navItems.map((item) => {
                const active =
                  item.href === "/admin"
                    ? pathname === "/admin" || pathname.startsWith("/admin/polls")
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex min-h-[38px] items-center gap-2 rounded-control px-3 text-xs font-medium transition ${
                      active
                        ? "bg-surface-elevated text-ink-primary border border-line-strong"
                        : "text-ink-secondary hover:bg-surface hover:text-ink-primary"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 text-accent" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/"
              target="_blank"
              className="hidden min-h-[38px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3 text-xs font-medium text-ink-secondary transition hover:border-accent hover:text-ink-primary sm:inline-flex"
            >
              <span>Public view</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>

            <div className="hidden text-right lg:block">
              <p className="text-xs font-semibold text-ink-primary">{adminName}</p>
              <p className="text-[11px] text-ink-muted">
                {adminEmail} · {adminRole}
                {mfaEnabled ? " · MFA" : ""}
              </p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-line-subtle bg-surface px-3 text-xs font-medium text-ink-secondary transition hover:border-danger/50 hover:text-danger"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Mobile nav strip */}
        <div className="flex items-center gap-1 overflow-x-auto border-t border-line-subtle px-3 py-2 md:hidden">
          {navItems.map((item) => {
            const active =
              item.href === "/admin"
                ? pathname === "/admin" || pathname.startsWith("/admin/polls")
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
                  active
                    ? "bg-surface-elevated text-ink-primary border border-line-strong"
                    : "text-ink-secondary"
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-accent" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
