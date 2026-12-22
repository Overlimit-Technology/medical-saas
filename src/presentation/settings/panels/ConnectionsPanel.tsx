"use client";

import ChannelsSettings from "@/presentation/messaging/settings/ChannelsSettings";
import WhatsAppUsageCard from "@/presentation/messaging/WhatsAppUsageCard";
import { zs } from "@/presentation/ui/zs";

export default function ConnectionsPanel() {
  return (
    <div className="flex flex-col gap-5">
      <ChannelsSettings />
      <section className={zs.card}>
        <WhatsAppUsageCard />
      </section>
    </div>
  );
}
