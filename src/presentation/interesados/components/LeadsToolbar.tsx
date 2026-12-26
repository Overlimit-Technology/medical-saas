"use client";

/**
 * Barra del embudo, en una sola fila: buscar (tecla "/"), los atajos de cada día con su cantidad (una
 * pastilla blanca se desliza al elegido), y a la derecha Filtros, tablero o lista, "Más" y "Nuevo".
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Download, Ellipsis, Gauge, KanbanSquare, LayoutTemplate, List, Plus, Search, Settings2, SlidersHorizontal, Upload, X } from "lucide-react";
import { chileDateString } from "@/lib/chileTime";
import type { DoctorOption, LeadChannel } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS, PRIORITY_LABELS } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { Select } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { useLiquidBox } from "@/presentation/ui/motion";
import { btnClass } from "@/presentation/ui/zs";
// El panel se cierra al tocar fuera, salvo dentro de la lista de un Select (va en un portal).
import { useDismiss } from "@/presentation/ui/useDismiss";
import type { LeadFilters, ViewMode } from "../LeadsViewModel";
import { EMPTY_FILTERS } from "../LeadsViewModel";
import { QUICK_FILTERS, type QuickFilter } from "../leadInsights";

type Props = {
  filters: LeadFilters;
  onFiltersChange: (fn: (prev: LeadFilters) => LeadFilters) => void;
  quickFilter: QuickFilter;
  quickCounts: Record<QuickFilter, number>;
  onQuickFilter: (q: QuickFilter) => void;
  /** Cuántos se ven con los filtros y cuántos hay en total. */
  shown: number;
  total: number;
  onClear: () => void;
  columns: PipelineColumn[];
  tags: string[];
  doctors: DoctorOption[];
  byChannel: Record<string, number>;
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  onAdd: () => void;
  onEditStages: () => void;
  /** D-182: reglas de puntuación y contenido de la tarjeta. */
  onScoring?: () => void;
  onCardPrefs?: () => void;
  onExport: () => string;
  onImport: (json: string) => void;
};


const iconBtn = "grid h-9 w-9 place-items-center rounded-xl text-slate-500 outline-none transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60";

export default function LeadsToolbar(p: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [measured, setMeasured] = useState<{ left: number; width: number } | null>(null);
  useDismiss(filtersOpen, () => setFiltersOpen(false), filtersRef);
  useDismiss(moreOpen, () => setMoreOpen(false), moreRef);

  // "/" lleva al buscador (si no se está escribiendo en otro lado).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Pastilla de los atajos: se estira y se recoge sobre el elegido.
  useLayoutEffect(() => {
    const el = chipsRef.current?.querySelector<HTMLElement>(`[data-quick="${p.quickFilter}"]`);
    setMeasured(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, [p.quickFilter, p.quickCounts]);
  const pill = useLiquidBox(measured, true);

  const set = (key: keyof LeadFilters, value: string) => p.onFiltersChange((prev) => ({ ...prev, [key]: value }));
  const advanced = (["channel", "columnId", "doctorId", "tag", "priority", "sector"] as const).filter((k) => p.filters[k]).length;
  const channels = (Object.keys(CHANNEL_LABELS) as LeadChannel[]).filter((c) => (p.byChannel[c] ?? 0) > 0);
  const filtered = p.shown !== p.total;

  const handleExport = () => {
    const json = p.onExport();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `interesados-${chileDateString(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") p.onImport(reader.result);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const menuItem = "zs-pop-item flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-white";

  return (
    // Desde 1024px va siempre en una fila: si faltan unos píxeles, los atajos se desplazan de lado
    // (con un leve desvanecido) en vez de mandar Filtros y "Nuevo" a una segunda fila.
    <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 lg:flex-nowrap">
      {/* Buscar */}
      <label className="flex h-9 w-full shrink-0 items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[196px]">
        <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
        <input
          ref={searchRef}
          type="text"
          value={p.filters.search}
          onChange={(e) => set("search", e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && set("search", "")}
          placeholder="Buscar"
          aria-label="Buscar interesado por nombre, teléfono o correo"
          className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
        {p.filters.search ? (
          <button type="button" onClick={() => set("search", "")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        ) : (
          <kbd className="hidden rounded-md border border-slate-200 px-1.5 font-sans text-[11px] font-medium text-slate-400 lg:inline">/</kbd>
        )}
      </label>

      {/* Atajos de cada día */}
      <div
        ref={chipsRef}
        role="group"
        aria-label="Atajos"
        className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] lg:flex-1 lg:[mask-image:linear-gradient(to_right,#000_calc(100%-14px),transparent)]"
      >
        {pill ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(13,27,42,.12)] transition-[left,width] duration-[260ms] [transition-timing-function:cubic-bezier(.22,1,.36,1)]"
            style={{ left: pill.left, width: pill.width }}
          />
        ) : null}
        {QUICK_FILTERS.map((q) => {
          const active = q.key === p.quickFilter;
          const n = p.quickCounts[q.key] ?? 0;
          return (
            <button
              key={q.key}
              type="button"
              data-quick={q.key}
              aria-pressed={active}
              title={q.hint}
              onClick={() => p.onQuickFilter(active && q.key !== "all" ? "all" : q.key)}
              className={cn(
                "relative z-[1] inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm transition-colors duration-200",
                active ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900"
              )}
            >
              {q.key === "overdue" && n > 0 ? <span className="zs-breath h-1.5 w-1.5 rounded-full bg-[#e5484d]" aria-hidden="true" /> : null}
              {q.label}
              <span className={cn("text-xs tabular-nums", active ? "text-slate-500" : "text-slate-400")}>{n}</span>
            </button>
          );
        })}
      </div>

      {filtered ? (
        <span className="zs-pop-item shrink-0 whitespace-nowrap text-[13px] text-slate-500">
          {p.shown} de {p.total} ·{" "}
          <button type="button" onClick={p.onClear} className="font-medium text-accent-strong hover:underline">
            Quitar filtros
          </button>
        </span>
      ) : null}

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {/* Más filtros */}
        <div ref={filtersRef} className="relative">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            aria-haspopup="dialog"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium outline-none transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60",
              advanced > 0 ? "text-slate-900" : "text-slate-500"
            )}
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.9} />
            <span className="max-sm:sr-only">Filtros</span>
            {advanced > 0 ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent">{advanced}</span> : null}
          </button>
          {filtersOpen ? (
            <div role="dialog" aria-label="Filtros" className="zs-glass-strong zs-pop-menu absolute right-0 top-[calc(100%+6px)] z-40 w-[290px] rounded-[18px] p-3" style={{ "--ox": "100%" } as CSSProperties}>
              <div className="grid gap-2.5">
                {channels.length > 0 ? (
                  <FilterField label="Origen" k={0}>
                    <Select
                      size="sm"
                      ariaLabel="Origen"
                      value={p.filters.channel}
                      onChange={(v) => set("channel", v)}
                      options={[{ value: "", label: "Todos los orígenes" }, ...channels.map((c) => ({ value: c, label: `${CHANNEL_LABELS[c]} (${p.byChannel[c]})` }))]}
                    />
                  </FilterField>
                ) : null}
                <FilterField label="Etapa" k={1}>
                  <Select size="sm" ariaLabel="Etapa" value={p.filters.columnId} onChange={(v) => set("columnId", v)} options={[{ value: "", label: "Todas las etapas" }, ...p.columns.map((c) => ({ value: c.id, label: c.name }))]} />
                </FilterField>
                {p.doctors.length > 0 ? (
                  <FilterField label="Profesional" k={2}>
                    <Select size="sm" ariaLabel="Profesional" value={p.filters.doctorId} onChange={(v) => set("doctorId", v)} options={[{ value: "", label: "Todos los profesionales" }, ...p.doctors.map((d) => ({ value: d.id, label: d.name }))]} />
                  </FilterField>
                ) : null}
                <FilterField label="Prioridad" k={3}>
                  <Select
                    size="sm"
                    ariaLabel="Prioridad"
                    value={p.filters.priority}
                    onChange={(v) => set("priority", v)}
                    options={[{ value: "", label: "Todas las prioridades" }, ...(Object.entries(PRIORITY_LABELS) as [string, string][]).map(([value, label]) => ({ value, label }))]}
                  />
                </FilterField>
                {p.tags.length > 0 ? (
                  <FilterField label="Etiqueta" k={4}>
                    <Select size="sm" ariaLabel="Etiqueta" value={p.filters.tag} onChange={(v) => set("tag", v)} options={[{ value: "", label: "Todas las etiquetas" }, ...p.tags.map((t) => ({ value: t, label: t }))]} />
                  </FilterField>
                ) : null}
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-3">
                <button
                  type="button"
                  disabled={advanced === 0}
                  onClick={() => p.onFiltersChange((prev) => ({ ...EMPTY_FILTERS, search: prev.search }))}
                  className="text-[13px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40"
                >
                  Limpiar
                </button>
                <button type="button" onClick={() => setFiltersOpen(false)} className={btnClass("navy", "sm", "!h-8 !px-3.5 !text-[13px]")}>
                  Listo
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Tablero o lista */}
        <div role="tablist" aria-label="Vista" className="inline-flex rounded-xl bg-slate-200/50 p-0.5">
          {(
            [
              { id: "kanban", label: "Tablero", Icon: KanbanSquare },
              { id: "table", label: "Lista", Icon: List },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = p.viewMode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => p.onViewMode(id)}
                title={label}
                aria-label={label}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-[10px] outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-accent/60",
                  active ? "bg-white text-slate-900 shadow-[0_1px_3px_rgba(13,27,42,.12)]" : "text-slate-500 hover:text-slate-900"
                )}
              >
                <Icon className="h-4 w-4" strokeWidth={1.9} />
              </button>
            );
          })}
        </div>

        {/* Más */}
        <div ref={moreRef} className="relative">
          <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen} aria-label="Más opciones" className={iconBtn}>
            <Ellipsis className="h-4 w-4" strokeWidth={2} />
          </button>
          {moreOpen ? (
            <div role="menu" className="zs-glass-strong zs-pop-menu absolute right-0 top-[calc(100%+6px)] z-40 w-52 rounded-[16px] p-1.5" style={{ "--ox": "100%" } as CSSProperties}>
              <button type="button" role="menuitem" className={menuItem} onClick={() => { setMoreOpen(false); p.onEditStages(); }}>
                <Settings2 className="h-4 w-4" strokeWidth={1.9} />
                Editar etapas
              </button>
              {p.onScoring ? (
                <button type="button" role="menuitem" className={menuItem} style={{ "--k": 1 } as CSSProperties} onClick={() => { setMoreOpen(false); p.onScoring?.(); }}>
                  <Gauge className="h-4 w-4" strokeWidth={1.9} />
                  Prioridad
                </button>
              ) : null}
              {p.onCardPrefs ? (
                <button type="button" role="menuitem" className={menuItem} style={{ "--k": 1 } as CSSProperties} onClick={() => { setMoreOpen(false); p.onCardPrefs?.(); }}>
                  <LayoutTemplate className="h-4 w-4" strokeWidth={1.9} />
                  Contenido de la tarjeta
                </button>
              ) : null}
              <button type="button" role="menuitem" className={menuItem} style={{ "--k": 1 } as CSSProperties} onClick={() => { setMoreOpen(false); handleExport(); }}>
                <Download className="h-4 w-4" strokeWidth={1.9} />
                Exportar (JSON)
              </button>
              <button type="button" role="menuitem" className={menuItem} style={{ "--k": 2 } as CSSProperties} onClick={() => { setMoreOpen(false); fileRef.current?.click(); }}>
                <Upload className="h-4 w-4" strokeWidth={1.9} />
                Importar (JSON)
              </button>
            </div>
          ) : null}
          <input ref={fileRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
        </div>

        <button type="button" onClick={p.onAdd} className={btnClass("primary", "sm", "ml-1 !h-9 max-sm:!w-9 max-sm:!px-0")}>
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          <span className="max-sm:sr-only">Nuevo interesado</span>
        </button>
      </div>
    </div>
  );
}

function FilterField({ label, k, children }: { label: string; k: number; children: React.ReactNode }) {
  return (
    <div className="zs-pop-item grid gap-1" style={{ "--k": k } as CSSProperties}>
      <span className="text-xs font-medium uppercase tracking-[0.08em] text-slate-500">{label}</span>
      {children}
    </div>
  );
}
