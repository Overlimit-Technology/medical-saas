"use client";

import AppShell from "@/presentation/shell/AppShell";
import PresenceTracker from "@/presentation/common/PresenceTracker";
import NotificationsSidebar from "@/presentation/common/NotificationsSidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PresenceTracker />
      <AppShell aside={<NotificationsSidebar />}>{children}</AppShell>
    </>
  );
}
