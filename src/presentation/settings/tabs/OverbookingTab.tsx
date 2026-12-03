"use client";

import { useCallback, useEffect, useState } from "react";
import { useUnsavedChanges } from "@/presentation/common/useUnsavedChanges";

type OverbookingConfig = { enabled: boolean; maxPerDay: number };

/** Sobrecupos: permitir citas extra encima de horas ya tomadas y su tope diario. */
export default function OverbookingTab() {
  const [config, setConfig] = useState<OverbookingConfig | null>(null);
  const [draftMax, setDraftMax] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const apply = (json: OverbookingConfig) => {
    setConfig({ enabled: json.enabled, maxPerDay: json.maxPerDay });
    setDraftMax(json.maxPerDay);
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/clinic-settings/overbooking", { credentials: "include", cache: "no-store" });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo cargar.");
      apply(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (patch: Partial<OverbookingConfig>) => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/clinic-settings/overbooking", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      apply(json);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  useUnsavedChanges(Boolean(config) && draftMax !== config?.maxPerDay);

  if (!config) return <p className="text-sm text-slate-500">{error ?? "Cargando..."}</p>;

  const maxInvalid = !Number.isInteger(draftMax) || draftMax < 0 || draftMax > 20;
  const dirty = draftMax !== config.maxPerDay;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Sobrecupos</h2>
            <p className="mt-1 max-w-[62ch] text-sm text-slate-500">
              Permite agendar una cita extra encima de una hora que ya está tomada. Cuando recepción elige un horario
              ocupado, la agenda ofrece darlo como sobrecupo; queda marcado con <strong>SC</strong> y se avisa al
              profesional. Un paciente nunca puede quedar con dos citas a la misma hora.
            </p>
          </div>
          <label htmlFor="overbooking-enabled" className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input
              id="overbooking-enabled"
              type="checkbox"
              checked={config.enabled}
              disabled={saving}
              onChange={(event) => void save({ enabled: event.target.checked })}
              className="h-4 w-4 accent-accent-mid"
            />
            {config.enabled ? "Habilitado" : "Deshabilitado"}
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label htmlFor="overbooking-max" className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            Máximo de sobrecupos por profesional al día (0 = sin límite)
            <input
              id="overbooking-max"
              type="number"
              min={0}
              max={20}
              disabled={!config.enabled}
              value={Number.isNaN(draftMax) ? "" : draftMax}
              onChange={(e) => setDraftMax(e.target.valueAsNumber)}
              className="h-10 w-48 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 disabled:bg-slate-50 disabled:text-slate-400"
            />
          </label>
          <button
            type="button"
            disabled={saving || !dirty || maxInvalid || !config.enabled}
            onClick={() => void save({ maxPerDay: draftMax })}
            className="h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-[#080b04] hover:bg-accent disabled:opacity-50"
          >
            Guardar
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Los sobrecupos ya agendados se mantienen aunque bajes el límite o desactives la opción.
        </p>

        {saved ? <p className="mt-3 text-sm text-emerald-600">Cambios guardados.</p> : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      </section>
    </div>
  );
}
