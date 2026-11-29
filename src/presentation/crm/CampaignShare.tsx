"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import MassSendDialog from "@/presentation/events/MassSendDialog";
import { eventUrl, promotionUrl, type MassStatus } from "@/presentation/events/types";

export default function CampaignShare({ item, massStatus, clinicName }: {
  item: { id: string; title: string; kind: "event" | "promotion"; slug: string };
  massStatus: MassStatus | null;
  clinicName: string;
}) {
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const router = useRouter();

  function invitation(channel: "whatsapp" | "email") {
    const link = item.kind === "event" ? eventUrl(item.slug) : promotionUrl(item.slug);
    return `${item.title} · ${clinicName}\nMás información: ${link}?ref=${channel}`;
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded-full border px-3 py-1" onClick={() => {
        window.open(`https://wa.me/?text=${encodeURIComponent(invitation("whatsapp"))}`, "_blank", "noopener,noreferrer");
      }}>Compartir por WhatsApp</button>
      {massStatus?.canSend && (
        <button type="button" className="rounded-full border px-3 py-1"
          onClick={() => setEmailMessage(invitation("email"))}>Enviar por correo</button>
      )}
      {massStatus?.canSend && emailMessage !== null && (
        <MassSendDialog
          target={item.kind === "event" ? { kind: "event", item } : { kind: "promotion", item }}
          initialMessage={emailMessage} clinicName={clinicName} status={massStatus} doctors={[]}
          onClose={() => setEmailMessage(null)} onSent={() => router.refresh()} />
      )}
    </div>
  );
}
