import type { Metadata } from "next";
import MessagingInbox from "@/presentation/messaging/MessagingInbox";

export const metadata: Metadata = { title: "Mensajes · Zensya" };

// Bandeja unificada de WhatsApp, Instagram y Messenger (permiso "Chat Meta" o administrador).
// Es la misma que aparece en Interesados > Conversaciones.
export default function MensajesPage() {
  return (
    <div className="h-[calc(100dvh-7rem)] min-h-[560px]">
      <MessagingInbox />
    </div>
  );
}
