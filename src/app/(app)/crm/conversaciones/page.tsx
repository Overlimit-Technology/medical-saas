import type { Metadata } from "next";
import MessagingInbox from "@/presentation/messaging/MessagingInbox";

export const metadata: Metadata = { title: "Conversaciones · CRM · Zensya" };

// Bandeja unificada de WhatsApp, Instagram y Messenger (permiso "Chat Meta" o administrador).
// Antes vivía en /mensajes (que ahora redirige aquí, next.config.mjs).
export default function ConversacionesPage() {
  return (
    <div className="h-[calc(100dvh-7rem)] min-h-[560px]">
      <MessagingInbox />
    </div>
  );
}
