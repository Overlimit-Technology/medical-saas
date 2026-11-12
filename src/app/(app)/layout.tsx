"use client";

import AppShell from "@/presentation/shell/AppShell";
import PresenceTracker from "@/presentation/common/PresenceTracker";
import NotificationsSidebar from "@/presentation/common/NotificationsSidebar";
import { usePathname } from "next/navigation";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isSuperAdminDashboard = pathname.startsWith("/dashboard/admin");

  if (isSuperAdminDashboard) {
    return (
      <div className="h-screen overflow-hidden bg-slate-50 text-slate-900">
        <PresenceTracker />
        <main className="h-full min-h-0 min-w-0">{children}</main>
      </div>
    );
  }

  return (
    <>
      <PresenceTracker />
      <AppShell aside={<NotificationsSidebar />}>{children}</AppShell>
    </>
  );
}
