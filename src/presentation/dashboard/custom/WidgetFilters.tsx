"use client";

/**
 * Filtros de un widget (widgets personalizados): sede, profesional y etapa del pipeline. Solo aparecen
 * los que la métrica admite; la sede, solo si la persona trabaja en más de una. Vacío = sin filtro.
 */
import { useEffect, useState } from "react";
import { DOCTOR_FILTERABLE, STAGE_FILTERABLE, type DashboardScope, type WidgetConfig, type WidgetFilters } from "@/lib/dashboard/catalog";
import { zs } from "@/presentation/ui/zs";

type Option = { id: string; name: string };
type Options = { sedes: Option[]; clinicId: string; doctors: Option[]; stages: Option[] };

export default function WidgetFiltersField({
  scope,
  widget,
  onChange,
}: {
  scope: DashboardScope;
  widget: WidgetConfig;
  onChange: (filters: WidgetFilters | null) => void;
}) {
  const f = widget.filters ?? {};
  const [opts, setOpts] = useState<Options | null>(null);
  const byDoctor = DOCTOR_FILTERABLE.has(widget.metric);
  const byStage = STAGE_FILTERABLE.has(widget.metric);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ scope });
    if (f.clinicId) qs.set("sede", f.clinicId);
    fetch(`/api/dashboard/filtros?${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; data?: Options }) => alive && j.ok && j.data && setOpts(j.data))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope, f.clinicId]);

  if (!opts) return null;
  const several = opts.sedes.length > 0;
  if (!several && !byDoctor && !byStage) return null;

  const set = (patch: WidgetFilters) => {
    const next = { ...f, ...patch };
    onChange(next.clinicId || next.doctorId || next.stageId ? next : null);
  };
  const select = `${zs.input} !min-h-11 !py-2`;

  return (
    <div className="mb-6">
      <span className={`${zs.label} mb-2 block`}>Filtros</span>
      <div className="flex flex-col gap-2">
        {several ? (
          <select
            className={select}
            aria-label="Sede"
            value={f.clinicId ?? ""}
            // Al cambiar de sede, el profesional y la etapa de la otra ya no sirven.
            onChange={(e) => set({ clinicId: e.target.value || null, doctorId: null, stageId: null })}
          >
            <option value="">Esta sede</option>
            {opts.sedes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        {byDoctor ? (
          <select className={select} aria-label="Profesional" value={f.doctorId ?? ""} onChange={(e) => set({ doctorId: e.target.value || null })}>
            <option value="">Todos los profesionales</option>
            {opts.doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ) : null}
        {byStage ? (
          <select className={select} aria-label="Etapa" value={f.stageId ?? ""} onChange={(e) => set({ stageId: e.target.value || null })}>
            <option value="">Todas las etapas</option>
            {opts.stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">Las fechas se eligen en «Periodo». Duplica el widget para comparar profesionales o etapas lado a lado.</p>
    </div>
  );
}
