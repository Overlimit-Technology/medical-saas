"use client";

import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";

/** Interruptor de la IA en la ficha clinica para toda la sede. */
export default function ClinicalAiTab() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/clinic-settings/clinical-ai", { credentials: "include" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setEnabled(j.enabled) : setError(j.error ?? "No se pudo cargar.")))
      .catch(() => setError("No se pudo cargar."));
  }, []);

  const toggle = async () => {
    if (enabled === null) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/clinic-settings/clinical-ai", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error ?? "No se pudo guardar.");
      setEnabled(j.enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  if (enabled === null) return <p className="text-sm text-slate-500">{error ?? "Cargando..."}</p>;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
            <Sparkles size={18} />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Asistente IA en la ficha clinica</h2>
            <p className="mt-1 max-w-[62ch] text-sm text-slate-500">
              Agrega a la nota de cada atencion un espacio para dictar o pegar lo conversado y pedirle a la IA que proponga la
              nota. El profesional siempre revisa antes de firmar. El dictado se guarda cifrado y no se imprime.
            </p>
            <p className="mt-2 text-xs text-amber-700">
              La conexion con el proveedor de IA aun no esta lista: al activarlo aparece el campo, pero &ldquo;Proponer nota&rdquo; avisa que falta conectarla.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={saving}
          onClick={() => void toggle()}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${enabled ? "bg-violet-600" : "bg-slate-200"}`}
        >
          <span className={`absolute left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${enabled ? "translate-x-5" : ""}`} />
          {saving && <Loader2 size={12} className="absolute -right-5 animate-spin text-slate-400" />}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
    </section>
  );
}
