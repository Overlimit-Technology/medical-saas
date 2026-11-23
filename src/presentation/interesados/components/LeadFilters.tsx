"use client";

import { useRef } from "react";
import type { DoctorOption } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import type { LeadFilters as FiltersType } from "../LeadsViewModel";
import { Select } from "@/presentation/ui";

type Props = {
  filters: FiltersType;
  columns: PipelineColumn[];
  tags: string[];
  doctors: DoctorOption[];
  onFiltersChange: (fn: (prev: FiltersType) => FiltersType) => void;
  onExport: () => string;
  onImport: (json: string) => void;
};

export default function LeadFilters({ filters, columns, tags, doctors, onFiltersChange, onExport, onImport }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (key: keyof FiltersType, value: string) => {
    onFiltersChange((prev) => ({ ...prev, [key]: value }));
  };

  const handleExport = () => {
    const json = onExport();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `leads-export-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") onImport(reader.result); };
    reader.readAsText(file);
    e.target.value = "";
  };

  const hasFilters = filters.search || filters.sector || filters.columnId || filters.priority || filters.tag || filters.doctorId;

  return (
    <div className="mb-2 flex shrink-0 flex-wrap items-center gap-2">
      {/* Search */}
      <div className="relative">
        <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        <input type="text" value={filters.search} onChange={(e) => set("search", e.target.value)} placeholder="Buscar interesado…" aria-label="Buscar interesado"
          className="w-56 rounded-full border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink-2 outline-none transition placeholder:text-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/20" />
      </div>

      {doctors.length > 0 && (
        <Select size="sm" wrapperClassName="w-44" ariaLabel="Profesional" value={filters.doctorId} onChange={(v) => set("doctorId", v)} options={[{ value: "", label: "Todos los profesionales" }, ...doctors.map((d) => ({ value: d.id, label: d.name }))]} />
      )}

      <Select size="sm" wrapperClassName="w-40" ariaLabel="Etapa" value={filters.columnId} onChange={(v) => set("columnId", v)} options={[{ value: "", label: "Todas las etapas" }, ...columns.map((c) => ({ value: c.id, label: c.name }))]} />

      {tags.length > 0 && (
        <Select size="sm" wrapperClassName="w-40" ariaLabel="Etiqueta" value={filters.tag} onChange={(v) => set("tag", v)} options={[{ value: "", label: "Todas las etiquetas" }, ...tags.map((t) => ({ value: t, label: t }))]} />
      )}

      {hasFilters && (
        <button type="button" onClick={() => onFiltersChange(() => ({ search: "", channel: "", sector: "", columnId: "", priority: "", tag: "", doctorId: "" }))} className="text-[11px] font-medium text-ink-2 hover:text-ink transition">Limpiar</button>
      )}

      <div className="flex-1" />

      <button type="button" onClick={handleExport} className="rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink-2 transition hover:bg-surface-2">
        <span className="flex items-center gap-1">
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
          Exportar
        </span>
      </button>
      <button type="button" onClick={() => fileRef.current?.click()} className="rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink-2 transition hover:bg-surface-2">
        <span className="flex items-center gap-1">
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
          Importar
        </span>
      </button>
      <input ref={fileRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
    </div>
  );
}
