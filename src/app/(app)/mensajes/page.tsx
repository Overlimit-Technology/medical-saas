import type { Metadata } from "next";
import MessagingInbox from "@/presentation/messaging/MessagingInbox";

export const metadata: Metadata = { title: "Mensajes · Zensya" };

// Bandeja unificada de WhatsApp, Instagram y Messenger (permiso "Chat Meta" o administrador).
export default function MensajesPage() {
  return (
    <div className="-mx-8 -my-8 h-screen p-3 sm:p-4">
      <MessagingInbox />
    </div>
  );
}
