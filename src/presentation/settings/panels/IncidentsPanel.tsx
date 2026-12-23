"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { INCIDENTS_ABOUT } from "@/lib/quality/adverseEvents";
import { refreshShell } from "@/presentation/shell/useShell";
import { Card } from "@/presentation/ui/zs";

/** Registro de incidentes: qué es, y encender o apagar. */
export default function IncidentsPanel() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/clinic-settings/incidents", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setEnabled(j.enabled) : setError(j.error ?? "No se pudo cargar.")))
      .catch(() => setError("No se pudo cargar. Revisa tu conexión."));
  }, []);

  const toggle = async () => {
    setSaving(true);
    setError(null);
    const j = await fetch("/api/clinic-settings/incidents", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !enabled }) }).then((r) => r.json()).catch(() => null);
    setSaving(false);
    if (!j?.ok) return setError(j?.error ?? "No se pudo guardar. Prueba de nuevo.");
    setEnabled(j.enabled);
    refreshShell();
  };

  return (
    <Card>
      <p className="max-w-[62ch] text-[15px] leading-relaxed text-slate-700">{INCIDENTS_ABOUT}</p>
      {enabled === null ? null : (
        <div className="mt-5 flex items-center gap-3">
          <button type="button" role="switch" aria-checked={enabled} aria-label="Registro de incidentes" disabled={saving} onClick={() => void toggle()} className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${enabled ? "bg-accent-strong" : "bg-slate-300"}`}>
            <span className={`absolute left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${enabled ? "translate-x-5" : ""}`} />
          </button>
          <span className="text-sm font-semibold text-slate-900">{enabled ? "Encendido" : "Apagado"}</span>
        </div>
      )}
      <p className="mt-3 text-[13px] text-slate-600" role="status">
        {enabled ? (
          <>Está en el menú, en Gestión, y cualquiera del equipo puede anotar. <Link href="/eventos-adversos" className="font-semibold text-accent-strong underline underline-offset-2">Abrir el registro</Link></>
        ) : enabled === false ? "No aparece en el menú. Si había algo anotado, sigue guardado y vuelve al encenderlo." : null}
      </p>
      {error ? <p role="alert" className="mt-3 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p> : null}
    </Card>
  );
}
