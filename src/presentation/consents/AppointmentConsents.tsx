"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, FileSignature, Send, Tablet } from "lucide-react";
import { Badge, Button, useToast } from "@/presentation/ui";
import ConsentKiosk from "./ConsentKiosk";

type Item = {
  templateId: string;
  title: string;
  status: "signed" | "pending" | "missing";
  signedAt: string | null;
  signerName: string | null;
  request: { id: string; channel: string; expiresAt: string; sentVia: string[] } | null;
};

const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/**
 * PA04 · Consentimientos que pide la cita (por los tratamientos de su plan y su tipo de atención): estado y acciones
 * «Enviar enlace» (al celular del paciente) y «Firmar en tableta» (en recepción). Sin requisitos no muestra nada.
 */
export default function AppointmentConsents({
  appointmentId,
  patientId,
  attentionTypeKey,
  canAct = true,
  onChange,
}: {
  appointmentId: string;
  patientId: string;
  attentionTypeKey?: string | null;
  canAct?: boolean;
  onChange?: (missing: string[]) => void;
}) {
  const toast = useToast();
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [link, setLink] = useState<{ templateId: string; url: string } | null>(null);
  const [kiosk, setKiosk] = useState<{ id: string; token: string } | null>(null);

  const load = useCallback(async () => {
    const q = attentionTypeKey ? `?attentionTypeKey=${encodeURIComponent(attentionTypeKey)}` : "";
    const res = await fetch(`/api/appointments/${appointmentId}/consents${q}`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    const list: Item[] = json?.ok ? json.items : [];
    setItems(list);
    onChange?.(list.filter((i) => i.status !== "signed").map((i) => i.title));
  }, [appointmentId, attentionTypeKey, onChange]);

  useEffect(() => {
    setLink(null);
    void load();
  }, [load]);

  const create = async (item: Item, channel: "LINK" | "KIOSK") => {
    setBusy(`${channel}-${item.templateId}`);
    try {
      const res = await fetch("/api/consent-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, appointmentId, templateId: item.templateId, channel, send: channel === "LINK" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo crear el pedido de firma.");
      if (channel === "KIOSK") setKiosk({ id: json.id, token: json.token });
      else {
        setLink({ templateId: item.templateId, url: json.url });
        toast({
          tone: json.sent ? "success" : "info",
          message: json.sent ? `Enlace enviado por ${json.sent === "whatsapp" ? "WhatsApp" : "correo"}.` : json.sendError ?? "Enlace creado: cópialo y envíalo al paciente.",
        });
      }
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo crear el pedido de firma." });
    } finally {
      setBusy(null);
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <section aria-label="Consentimientos" className="rounded-xl border border-line p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <FileSignature className="h-4 w-4 text-ink-3" aria-hidden /> Consentimientos
      </h3>
      <ul className="mt-2 flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.templateId} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm text-ink">{i.title}</span>
              {i.status === "signed" ? (
                <Badge tone="success">Firmado</Badge>
              ) : i.status === "pending" ? (
                <Badge tone="warning">Enlace enviado</Badge>
              ) : (
                <Badge tone="danger">Pendiente</Badge>
              )}
            </div>
            {i.status === "signed" && i.signedAt ? (
              <p className="text-xs text-ink-3">
                {i.signerName} · {when(i.signedAt)}
              </p>
            ) : null}
            {i.status === "pending" && i.request ? <p className="text-xs text-ink-3">Vence el {when(i.request.expiresAt)}</p> : null}
            {i.status !== "signed" && canAct ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={Send} loading={busy === `LINK-${i.templateId}`} onClick={() => void create(i, "LINK")}>
                  {i.status === "pending" ? "Reenviar enlace" : "Enviar enlace"}
                </Button>
                <Button size="sm" variant="secondary" icon={Tablet} loading={busy === `KIOSK-${i.templateId}`} onClick={() => void create(i, "KIOSK")}>
                  Firmar en tableta
                </Button>
              </div>
            ) : null}
            {link?.templateId === i.templateId ? (
              <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-xs text-ink-2">{link.url}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Copy}
                  onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast({ tone: "success", message: "Enlace copiado." }))}
                >
                  Copiar
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {kiosk ? (
        <ConsentKiosk
          requestId={kiosk.id}
          token={kiosk.token}
          onClose={(signed) => {
            setKiosk(null);
            if (signed) toast({ tone: "success", message: "Consentimiento firmado y archivado en Documentos." });
            void load();
          }}
        />
      ) : null}
    </section>
  );
}
