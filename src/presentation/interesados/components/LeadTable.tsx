"use client";

/**
 * Vista de lista del embudo: los mismos interesados que el tablero, en filas, con todo el contexto a la
 * vista (etapa, origen, último contacto, próximo paso, profesional y valor) y orden por columna.
 * La etapa se cambia desde la misma fila: la píldora toma el color nuevo y la fila destella con él.
 * Las filas entran en cascada y, al pasar el cursor, muestran WhatsApp, archivar y eliminar.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Trash2 } from "lucide-react";
import type { DoctorOption, Lead } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS, PRIORITY_LABELS } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { useConfirm } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import type { RecentMove, SortConfig } from "../LeadsViewModel";
import { ago, initialsOf, lastTouchAt, nextStepOf } from "../leadInsights";
import { ChannelIcon } from "./channels";
import { STEP_DOT, STEP_TEXT, stepText } from "./KanbanCard";

type Props = {
  leads: Lead[];
  columns: PipelineColumn[];
  doctors: DoctorOption[];
  sort: SortConfig;
  now: Date;
  recentMove: RecentMove | null;
  onLeadClick: (id: string) => void;
  onMove: (leadId: string, toColumnId: string) => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
  onSort: (key: string) => void;
};

const GRID = "grid items-center gap-3";

/** Columnas de la lista; Profesional e Ingreso solo si el ancho del contenedor alcanza. */
const TRACKS = {
  name: { size: "minmax(200px,2.2fr)", min: 200 },
  stage: { size: "minmax(140px,1fr)", min: 140 },
  origin: { size: "112px", min: 112 },
  contact: { size: "100px", min: 100 },
  next: { size: "minmax(160px,1.4fr)", min: 160 },
  doctor: { size: "minmax(120px,0.9fr)", min: 120 },
  value: { size: "100px", min: 100 },
  created: { size: "84px", min: 84 },
  actions: { size: "84px", min: 84 },
};

export default function LeadTable({ leads, columns, doctors, sort, now, recentMove, onLeadClick, onMove, onArchive, onDelete, onSort }: Props) {
  const confirmDialog = useConfirm();
  const listRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const colMap = new Map(columns.map((c) => [c.id, c]));
  const docMap = new Map(doctors.map((d) => [d.id, d]));

  // El ancho real del contenedor (no el de la pantalla: al lado pueden ir el menú o los próximos pasos).
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Se mide al tiro (antes de pintar) y después en cada cambio de tamaño.
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const showDoctor = width === 0 || width >= 1060;
  const showCreated = width === 0 || width >= 1170;
  const tracks = [TRACKS.name, TRACKS.stage, TRACKS.origin, TRACKS.contact, TRACKS.next, ...(showDoctor ? [TRACKS.doctor] : []), TRACKS.value, ...(showCreated ? [TRACKS.created] : []), TRACKS.actions];
  const gridStyle = { gridTemplateColumns: tracks.map((t) => t.size).join(" ") };
  const minWidth = tracks.reduce((s, t) => s + t.min, 0) + (tracks.length - 1) * 12 + 24;

  // Cambio de etapa desde cualquier lugar: la fila destella con el color de su nueva etapa.
  useEffect(() => {
    if (!recentMove) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-row="${recentMove.id}"]`);
    const lead = leads.find((l) => l.id === recentMove.id);
    if (!row || !lead) return;
    row.style.setProperty("--t", colMap.get(lead.columnId)?.color ?? "#50c9d5");
    row.classList.remove("zs-moved");
    void row.offsetWidth;
    row.classList.add("zs-moved");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentMove?.seq]);

  const head = (label: string, key?: string, align: "left" | "right" = "left") => {
    const active = key && sort.key === key;
    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <div role="columnheader" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined} className={cn(align === "right" && "text-right")}>
        {key ? (
          <button
            type="button"
            onClick={() => onSort(key)}
            className={cn(
              "group inline-flex items-center gap-1 rounded-full px-1.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] transition-colors",
              active ? "text-accent-strong" : "text-slate-500 hover:text-slate-900"
            )}
          >
            {label}
            <Icon className={cn("h-3 w-3 transition-[opacity,transform] duration-300", !active && "opacity-0 group-hover:opacity-100")} strokeWidth={2.4} />
          </button>
        ) : (
          <span className="px-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</span>
        )}
      </div>
    );
  };

  return (
    <div ref={scrollRef} className="h-full overflow-auto rounded-[20px]" role="table" aria-label="Interesados" aria-rowcount={leads.length}>
      <div style={{ minWidth }} ref={listRef}>
        <div role="row" style={gridStyle} className={cn(GRID, "sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 px-3 py-2 backdrop-blur")}>
          {head("Interesado", "name")}
          {head("Etapa", "stage")}
          {head("Origen", "channel")}
          {head("Contacto")}
          {head("Próximo paso", "followUp")}
          {showDoctor ? head("Profesional") : null}
          {head("Valor", "budget", "right")}
          {showCreated ? head("Ingreso", "createdAt") : null}
          <span role="columnheader" className="sr-only">
            Acciones
          </span>
        </div>

        {leads.length === 0 ? (
          <div className="px-3 py-14 text-center text-sm text-slate-500">No hay interesados con estos filtros.</div>
        ) : (
          <div role="rowgroup" className="flex flex-col gap-1 p-1.5">
            {leads.map((lead, k) => {
              const doc = lead.assignedDoctorId ? docMap.get(lead.assignedDoctorId) : null;
              const touch = lastTouchAt(lead);
              const step = nextStepOf(lead, now);
              const phone = lead.phone.replace(/[^0-9]/g, "");
              return (
                <div
                  key={lead.id}
                  role="row"
                  data-row={lead.id}
                  tabIndex={0}
                  onClick={() => onLeadClick(lead.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onLeadClick(lead.id);
                  }}
                  style={{ ...gridStyle, "--k": k } as CSSProperties}
                  className={cn(
                    GRID,
                    "zs-row-in zs-quick-host group relative cursor-pointer rounded-2xl px-3 py-2.5 outline-none transition-[background-color,box-shadow] duration-200 hover:bg-white hover:shadow-[0_10px_24px_-16px_rgba(13,27,42,.4)] focus-visible:ring-2 focus-visible:ring-accent/60"
                  )}
                >
                  <div role="cell" className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600" title={`Prioridad ${PRIORITY_LABELS[lead.priority].toLowerCase()}`}>
                      {initialsOf(lead.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-semibold text-slate-900">{lead.name || "Sin nombre"}</span>
                        {lead.converted ? <span className="shrink-0 rounded-full bg-success-soft px-1.5 py-px text-[9.5px] font-bold text-success">Paciente</span> : null}
                      </span>
                      <span className="block truncate text-[11.5px] text-slate-500">{[lead.company, lead.sector, lead.phone].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                  </div>

                  <div role="cell" onClick={(e) => e.stopPropagation()}>
                    <StagePicker value={lead.columnId} columns={columns} onChange={(colId) => onMove(lead.id, colId)} />
                  </div>

                  <div role="cell">
                    <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                      <ChannelIcon channel={lead.channel} className="h-3 w-3 text-slate-400" />
                      {CHANNEL_LABELS[lead.channel]}
                    </span>
                  </div>

                  <div role="cell" className="text-[12px] text-slate-600" title={touch ? new Date(touch).toLocaleString("es-CL") : "Sin mensajes ni notas"}>
                    {touch ? ago(touch, now) : <span className="text-slate-400">Sin contacto</span>}
                  </div>

                  <div role="cell" className="min-w-0">
                    <span className={cn("flex min-w-0 items-center gap-1.5 text-[12px]", STEP_TEXT[step.tone])} title={step.detail}>
                      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STEP_DOT[step.tone])} aria-hidden="true" />
                      <span className="truncate">{stepText(step)}</span>
                    </span>
                  </div>

                  {showDoctor ? (
                    <div role="cell" className="min-w-0 truncate text-[12px] text-slate-600">
                      {doc ? doc.name : <span className="text-slate-400">—</span>}
                    </div>
                  ) : null}

                  <div role="cell" className="text-right text-[12.5px] font-semibold tabular-nums text-slate-800">
                    {(lead.estimatedBudget ?? 0) > 0 ? `$${(lead.estimatedBudget ?? 0).toLocaleString("es-CL")}` : <span className="font-normal text-slate-400">—</span>}
                  </div>

                  {showCreated ? (
                    <div role="cell" className="text-[12px] tabular-nums text-slate-500">
                      {new Date(lead.createdAt).toLocaleDateString("es-CL", { day: "numeric", month: "short" })}
                    </div>
                  ) : null}

                  <div role="cell" className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                    <div className="zs-quick flex items-center gap-0.5 rounded-xl border border-white/90 bg-white p-0.5 shadow-[0_10px_20px_-10px_rgba(13,27,42,.4)]">
                      {phone ? (
                        <a
                          href={`https://wa.me/${phone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Escribir por WhatsApp a ${lead.name}`}
                          title="WhatsApp"
                          className="grid h-7 w-7 place-items-center rounded-lg text-success transition-[background-color,transform] duration-300 hover:scale-110 hover:bg-success-soft"
                        >
                          <ChannelIcon channel="whatsapp" className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onArchive(lead.id)}
                        aria-label={`Archivar a ${lead.name}`}
                        title="Archivar"
                        className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-[background-color,transform] duration-300 hover:scale-110 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Archive className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog({ title: "Eliminar este interesado", message: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" })) onDelete(lead.id);
                        }}
                        aria-label={`Eliminar a ${lead.name}`}
                        title="Eliminar"
                        className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-[background-color,transform] duration-300 hover:scale-110 hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Píldora de etapa que se despliega para cambiarla ahí mismo. Su color se funde al de la etapa nueva.
 * La lista va en el body (posición fija) para que el desplazamiento de la tabla no la recorte; se abre
 * hacia arriba si abajo no cabe y se cierra al desplazar.
 */
export function StagePicker({ value, columns, onChange, size = "sm" }: { value: string; columns: PipelineColumn[]; onChange: (columnId: string) => void; size?: "sm" | "md" }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const open = pos !== null;
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = columns.find((c) => c.id === value);

  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = () => {
    if (open) return setPos(null);
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const needed = columns.length * 38 + 16;
    setPos(window.innerHeight - r.bottom < needed && r.top > needed ? { left: r.left, bottom: window.innerHeight - r.top + 6 } : { left: r.left, top: r.bottom + 6 });
  };

  const color = current?.color ?? "#94a3b8";
  const up = pos?.bottom !== undefined;
  return (
    <div ref={ref} className="relative inline-block max-w-full">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Etapa: ${current?.name ?? "sin etapa"}. Cambiar`}
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-full font-semibold transition-[background-color,color,box-shadow] duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)] hover:shadow-[0_0_0_3px_var(--t-ring)]",
          size === "sm" ? "h-7 px-2.5 text-[11.5px]" : "h-9 px-3.5 text-[13px]"
        )}
        style={{ backgroundColor: `${color}1f`, color: "#0d1b2a", "--t-ring": `${color}33` } as CSSProperties}
      >
        <span className="h-2 w-2 shrink-0 rounded-full transition-colors duration-500" style={{ backgroundColor: color }} />
        <span className="truncate">{current?.name ?? "Sin etapa"}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-300", open && "rotate-180")} strokeWidth={2.4} />
      </button>
      {pos && typeof document !== "undefined"
        ? createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label="Elegir etapa"
          className="zs-glass-strong zs-pop-menu fixed z-[90] w-52 rounded-2xl p-1"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, "--ox": "20px", "--oy": up ? "100%" : "0" } as CSSProperties}
        >
          {columns.map((c, k) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={c.id === value}
              onClick={() => {
                setPos(null);
                if (c.id !== value) onChange(c.id);
              }}
              style={{ "--k": k } as CSSProperties}
              className="zs-pop-item flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-slate-700 transition-colors hover:bg-white"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {c.id === value ? <Check className="h-3.5 w-3.5 text-accent-strong" strokeWidth={2.4} /> : null}
            </button>
          ))}
        </div>,
            document.body
          )
        : null}
    </div>
  );
}
