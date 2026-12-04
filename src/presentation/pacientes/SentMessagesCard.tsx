"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, MessageCircle } from "lucide-react";
import { Badge, Card, CardHeader, EmptyState, ErrorState, List, ListRow, SkeletonRows } from "@/presentation/ui";
import { chileShortDate, chileTime } from "@/presentation/shell/format";

type Item = {
  id: string;
  channel: string;
  purpose: string;
  templateKey: string;
  status: string;
  skipReason: string | null;
  error: string | null;
  sendAfter: string | null;
  createdAt: string;
};

const TEMPLATE_LABEL: Record<string, string> = {
  recordatorio_cita: "Recordatorio de cita",
  confirmacion_cita: "Confirmación de cita",
  oferta_lista_espera: "Oferta de la lista de espera",
  documento_disponible: "Documento disponible",
  encuesta: "Encuesta de satisfacción",
};
const STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  QUEUED: { label: "En espera", tone: "neutral" },
  SENDING: { label: "Enviando", tone: "neutral" },
  SENT: { label: "Enviado", tone: "success" },
  DELIVERED: { label: "Entregado", tone: "success" },
  READ: { label: "Leído", tone: "success" },
  FAILED: { label: "Falló", tone: "danger" },
  SKIPPED: { label: "No enviado", tone: "warning" },
};

/** PS12 · Mensajes que la sede le envió al paciente (recordatorios, confirmaciones…), con estado y motivo. */
export default function SentMessagesCard({ patientId }: { patientId: string }) {
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; items: Item[] }>({ status: "loading", items: [] });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const res = await fetch(`/api/patients/${patientId}/messages`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setState({ status: "ready", items: json.items });
    } catch {
      setState({ status: "error", items: [] });
    }
  }, [patientId]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="px-5 pt-5">
        <CardHeader title="Mensajes enviados" description="Avisos por WhatsApp o correo. Si alguno no salió, aquí está el motivo." />
      </div>
      {state.status === "loading" ? (
        <div className="p-5"><SkeletonRows rows={2} label="Cargando mensajes" /></div>
      ) : state.status === "error" ? (
        <ErrorState compact onRetry={() => void load()} />
      ) : state.items.length === 0 ? (
        <EmptyState compact icon={MessageCircle} title="Todavía no se le ha enviado nada" />
      ) : (
        <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
          {state.items.map((m, i) => {
            const st = STATUS[m.status] ?? { label: m.status, tone: "neutral" as const };
            const Icon = m.channel === "whatsapp" ? MessageCircle : Mail;
            const detail = m.status === "SKIPPED" ? m.skipReason : m.status === "FAILED" ? m.error : m.status === "QUEUED" && m.sendAfter ? `Sale a las ${chileTime(m.sendAfter)} (horas de silencio)` : null;
            return (
              <ListRow
                key={m.id}
                index={i}
                leading={<Icon className="h-5 w-5 shrink-0 text-ink-3" aria-label={m.channel === "whatsapp" ? "WhatsApp" : "Correo"} />}
                title={TEMPLATE_LABEL[m.templateKey] ?? m.templateKey}
                meta={`${chileShortDate(m.createdAt)} · ${chileTime(m.createdAt)}${detail ? ` · ${detail}` : ""}`}
                trailing={<Badge tone={st.tone}>{st.label}</Badge>}
              />
            );
          })}
        </List>
      )}
    </Card>
  );
}
