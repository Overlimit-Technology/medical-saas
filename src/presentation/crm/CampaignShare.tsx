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
  const [history, setHistory] = useState<{ id: string; sequenceId: string; subject: string; scheduledAt: string; status: string }[] | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadHistory() {
    const params = new URLSearchParams({ [item.kind === "event" ? "eventId" : "promotionId"]: item.id });
    const response = await fetch(`/api/mass-sends?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo cargar el historial.");
    const data = await response.json();
    setHistory(data.items.filter((entry: { sequenceId: string | null }) => entry.sequenceId));
  }

  async function cancelSequence(sequenceId: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/mass-sends?sequenceId=${encodeURIComponent(sequenceId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("No se pudo cancelar.");
      const data = await response.json();
      setNotice(data.cancelled ? "Se cancelaron los pasos futuros." : "Ya no hay pasos futuros para cancelar.");
      await loadHistory();
    } catch {
      setNotice("No pudimos confirmar la cancelación.");
    } finally {
      setBusy(false);
    }
  }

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
      {massStatus?.isAdmin && (
        <details className="w-full" onToggle={(event) => {
          if (event.currentTarget.open) void loadHistory().catch(() => setNotice("No se pudo cargar el historial."));
        }}>
          <summary className="cursor-pointer">Secuencias de correo</summary>
          {history?.length === 0 && <p>No hay secuencias para esta publicación.</p>}
          <ul className="space-y-2">
            {history?.map((entry) => (
              <li key={entry.id}>
                <p>{entry.subject} · {new Date(entry.scheduledAt).toLocaleString("es-CL")} · {entry.status === "CANCELLED" ? "Cancelado" : entry.status === "SENT" ? "Procesado" : "Pendiente"}</p>
                {entry.status === "SENDING" && (
                  <button type="button" className="underline" disabled={busy}
                    onClick={() => void cancelSequence(entry.sequenceId)}>Cancelar próximos correos de la secuencia</button>
                )}
              </li>
            ))}
          </ul>
          <p role="status">{notice}</p>
        </details>
      )}
      {massStatus?.canSend && emailMessage !== null && (
        <MassSendDialog
          target={item.kind === "event" ? { kind: "event", item } : { kind: "promotion", item }}
          initialMessage={emailMessage} clinicName={clinicName} status={massStatus} doctors={[]}
          onClose={() => setEmailMessage(null)} onSent={() => { router.refresh(); if (history) void loadHistory().catch(() => setNotice("No se pudo cargar el historial.")); }} />
      )}
    </div>
  );
}
