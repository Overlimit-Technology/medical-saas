"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCLPNet } from "@/lib/format/clp";
import { WHATSAPP_EXTRA_MESSAGE_CLP } from "@/lib/plans/catalog";

type Usage = { sent: number; included: number; overage: number; overageEnabled: boolean; allowed: boolean; label: string; overageChargeClp: number; canEdit: boolean };

/** 2.4 · Uso de WhatsApp del mes y opción de cobro por mensaje extra (Configuración › Plan y Ajustes del CRM). */
export default function WhatsAppUsageCard({ compact = false }: { compact?: boolean }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/messaging/whatsapp-usage", { cache: "no-store" });
      const json = (await res.json()) as Usage & { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "No se pudo cargar el uso de WhatsApp.");
      setUsage(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el uso de WhatsApp.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (overageEnabled: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/messaging/whatsapp-usage", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ overageEnabled }) });
      const json = (await res.json()) as Usage & { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      setUsage(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  if (error) return <p className="text-[12.5px] text-rose-600">{error}</p>;
  if (!usage) return <p className="text-[12.5px] text-slate-500">Cargando uso de WhatsApp…</p>;
  const pct = Math.min(100, Math.round((usage.sent / Math.max(1, usage.included)) * 100));
  const tone = usage.sent >= usage.included ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-[#50C9D5]";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13.5px] font-semibold text-slate-900">WhatsApp</span>
        <span className="text-[13px] tabular-nums text-slate-700">{usage.label}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={usage.label}>
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      {usage.overage > 0 && (
        <p className="text-[12.5px] text-slate-600">
          {usage.overage.toLocaleString("es-CL")} mensajes extra este mes: {formatCLPNet(usage.overageChargeClp)} en tu próxima cuota.
        </p>
      )}
      {!usage.allowed && <p className="text-[12.5px] font-semibold text-rose-600">Cupo completo: los avisos salen por correo y la bandeja no envía WhatsApp.</p>}
      {!compact && (
        <label className="mt-1 flex items-start gap-2 text-[13px] text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={usage.overageEnabled} disabled={!usage.canEdit || saving} onChange={(e) => void toggle(e.target.checked)} />
          <span>
            <b className="font-semibold">Cobro por mensaje extra.</b> Al pasar el cupo se siguen enviando WhatsApp y cada mensaje extra suma {formatCLPNet(WHATSAPP_EXTRA_MESSAGE_CLP)} a la próxima cuota. Si lo desactivas, los avisos automáticos salen solo por correo.
            {!usage.canEdit && " Solo Administración puede cambiarlo."}
          </span>
        </label>
      )}
    </div>
  );
}
