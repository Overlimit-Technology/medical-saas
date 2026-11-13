"use client";

import { useEffect, useState } from "react";
import { Copy, KeyRound, MessageCircle, ShieldOff } from "lucide-react";
import { Button, Input, SidePanel, useConfirm, useToast } from "@/presentation/ui";

/**
 * Acceso del paciente a su portal (sesión 9): genera un enlace personal (vence en 30 días),
 * lo copia o lo abre en WhatsApp con el mensaje listo, y permite revocarlo. El enlace se ve una sola vez.
 */
export default function PortalAccess({ patientId, firstName, phone }: { patientId: string; firstName: string; phone: string | null }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<{ active: boolean; expiresAt: string | null; lastUsedAt: string | null } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const api = `/api/pacientes/${patientId}/portal`;

  useEffect(() => {
    if (!open) return;
    setLink(null);
    fetch(api, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j?.ok && setStatus(j.data))
      .catch(() => undefined);
  }, [open, api]);

  const create = async () => {
    if (status?.active) {
      const ok = await confirm({ title: "¿Crear un enlace nuevo?", message: "El enlace anterior deja de funcionar.", confirmLabel: "Crear enlace nuevo" });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await fetch(api, { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo crear.");
      setLink(json.data.url);
      setStatus({ active: true, expiresAt: json.data.expiresAt, lastUsedAt: null });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo crear." });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const ok = await confirm({ title: "¿Quitar el acceso al portal?", message: "El enlace deja de funcionar al tiro.", confirmLabel: "Quitar acceso", tone: "danger" });
    if (!ok) return;
    await fetch(api, { method: "DELETE" });
    setLink(null);
    setStatus({ active: false, expiresAt: null, lastUsedAt: null });
    toast({ tone: "success", message: "Acceso quitado." });
  };

  const text = link ? `Hola ${firstName}, este es tu enlace personal para ver y confirmar tus horas: ${link} (no lo compartas).` : "";
  const wa = link && phone ? `https://wa.me/${phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(text)}` : null;

  return (
    <>
      <Button variant="secondary" icon={KeyRound} onClick={() => setOpen(true)}>Portal del paciente</Button>
      <SidePanel open={open} onClose={() => setOpen(false)} title="Portal del paciente" description="Un enlace personal para que vea y confirme sus horas desde el celular. No muestra la ficha clínica.">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-2">
            {status?.active
              ? `Tiene un enlace vigente hasta el ${new Date(status.expiresAt!).toLocaleDateString("es-CL")}${status.lastUsedAt ? `; lo abrió por última vez el ${new Date(status.lastUsedAt).toLocaleDateString("es-CL")}` : "; todavía no lo abre"}.`
              : "Todavía no tiene un enlace vigente."}
          </p>
          {link ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-accent/40 bg-accent-soft/40 p-3">
              <p className="text-sm font-medium text-ink">Enlace nuevo (solo se muestra ahora):</p>
              <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Enlace del portal" />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={Copy} onClick={() => void navigator.clipboard.writeText(text).then(() => toast({ tone: "success", message: "Mensaje con el enlace copiado." }))}>Copiar mensaje</Button>
                {wa ? <Button size="sm" icon={MessageCircle} onClick={() => window.open(wa, "_blank", "noopener")}>Abrir en WhatsApp</Button> : null}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button icon={KeyRound} loading={busy} onClick={() => void create()}>{status?.active ? "Crear enlace nuevo" : "Crear enlace"}</Button>
            {status?.active ? <Button variant="ghost" icon={ShieldOff} onClick={() => void revoke()}>Quitar acceso</Button> : null}
          </div>
          <p className="text-xs text-ink-3">El enlace vence en 30 días. Queda registrado quién lo creó y cada vez que el paciente lo abre.</p>
        </div>
      </SidePanel>
    </>
  );
}
