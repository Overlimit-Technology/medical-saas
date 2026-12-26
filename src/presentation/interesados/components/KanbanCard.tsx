"use client";

/**
 * Tarjeta del tablero, en tres líneas: quién es; de dónde llegó y cuándo fue el último contacto; qué
 * sigue y cuánto vale. Nada más: notas, etiquetas y profesional están en el detalle.
 * Al pasar el cursor aparecen WhatsApp, Llamar y Avanzar (Moxen «Casilla»). El arrastre lo maneja
 * KanbanBoard (puntero + GSAP).
 */
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { Archive, ArrowRight, Ellipsis, Flame, ListTodo, Phone, Tag, Trash2 } from "lucide-react";
import { readableDateTime } from "@/lib/chileTime";
import { CardExtras, useLeadsExtras } from "../extras";
import type { Lead } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS } from "@/domain/leads/entities/Lead";
import { useConfirm } from "@/presentation/common/dialogs";
import { useCan } from "@/presentation/common/useAccess";
import { cn } from "@/presentation/ui/cn";
import { ago, lastTouchAt, moneyShort, nextStepOf, type NextStep, type NextStepTone } from "../leadInsights";
import { ChannelIcon } from "./channels";

type Props = {
  lead: Lead;
  columnColor: string;
  now: Date;
  /** Nombre de la etapa siguiente; sin ella no hay "Avanzar". */
  nextStageName?: string | null;
  onOpen: (id: string) => void;
  onAdvance: (id: string) => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
};

/** El próximo paso se marca con un punto de color y el texto en gris; solo lo vencido o de hoy toma color. */
export const STEP_DOT: Record<NextStepTone, string> = {
  overdue: "bg-[#e5484d]",
  today: "bg-[#e8a020]",
  soon: "bg-accent",
  later: "bg-slate-300",
  ai: "bg-[#8b5cf6]",
  none: "ring-1 ring-inset ring-slate-300",
};

export const STEP_TEXT: Record<NextStepTone, string> = {
  overdue: "text-[#be123c]",
  today: "text-[#a14806]",
  soon: "text-slate-600",
  later: "text-slate-500",
  ai: "text-slate-600",
  none: "text-slate-400",
};

/** "Vencido hace 4 d" en vez de "Seguimiento vencido hace 4 d": cabe en la tarjeta. */
export function stepText(step: NextStep) {
  if (step.tone === "overdue") return step.label.replace(/^Seguimiento /, "").replace(/^./, (c) => c.toUpperCase());
  return step.label;
}

function KanbanCard({ lead, columnColor, now, nextStageName, onOpen, onAdvance, onArchive, onDelete }: Props) {
  const confirmDialog = useConfirm();
  const extras = useLeadsExtras();
  const [tagging, setTagging] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const can = useCan();
  const menuRef = useRef<HTMLDivElement>(null);
  const budget = lead.estimatedBudget ?? 0;
  const touch = lastTouchAt(lead);
  const step = nextStepOf(lead, now);
  const phone = lead.phone.replace(/[^0-9]/g, "");
  const hot = lead.priority === "urgent" || lead.aiTemperature === "HOT";

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const iconBtn =
    "grid h-6 w-6 place-items-center rounded-md text-slate-400 transition-[background-color,color,transform] duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:scale-110 hover:bg-slate-100 hover:text-slate-900";

  return (
    <div
      onClick={() => onOpen(lead.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(lead.id);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`${lead.name || "Sin nombre"}. ${step.label}`}
      className="zs-quick-host group relative cursor-grab select-none rounded-[14px] border border-slate-200/70 bg-white py-3 pl-4 pr-3.5 shadow-[0_1px_2px_rgba(13,27,42,.04)] outline-none transition-[box-shadow,border-color,transform] duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)] hover:-translate-y-px hover:border-slate-300/80 hover:shadow-[0_10px_22px_-16px_rgba(13,27,42,.4)] focus-visible:ring-2 focus-visible:ring-accent/60 active:cursor-grabbing"
    >
      {/* Marca fina con el color de la etapa (al arrastrar toma el de la columna destino). */}
      <span data-accent aria-hidden="true" className="absolute inset-y-3 left-0 w-[3px] rounded-r-full transition-colors duration-300" style={{ backgroundColor: columnColor }} />

      {/* Al pasar el cursor el nombre se acorta para dejarle lugar a las acciones (no quedan encima). */}
      <p className="flex items-center gap-1.5 pr-1 text-sm font-semibold leading-snug text-slate-900 [@media(hover:hover)]:group-focus-within:pr-[100px] [@media(hover:hover)]:group-hover:pr-[100px]">
        <span data-pii className="truncate">{lead.name || "Sin nombre"}</span>
        {hot ? <Flame className="h-3.5 w-3.5 shrink-0 text-[#e5484d]" strokeWidth={2.2} aria-label="Prioritario" /> : null}
        {lead.converted ? <span className="shrink-0 rounded-full bg-success-soft px-1.5 py-px text-[11px] font-bold text-success">Paciente</span> : null}
      </p>

      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-slate-500" title={touch ? `Último contacto: ${readableDateTime(touch)}` : "Todavía no hay mensajes ni notas"}>
        <ChannelIcon channel={lead.channel} className="h-3 w-3 shrink-0" />
        <span className="truncate">
          {CHANNEL_LABELS[lead.channel] ?? "Otro"} · {touch ? ago(touch, now) : "sin contacto"}
        </span>
      </p>

      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className={cn("flex min-w-0 items-center gap-1.5", STEP_TEXT[step.tone])} title={step.detail ? `Sugerencia de la IA: ${step.detail}` : undefined}>
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STEP_DOT[step.tone])} aria-hidden="true" />
          <span className="truncate">{stepText(step)}</span>
        </span>
        {budget > 0 ? <span className="shrink-0 font-medium tabular-nums text-slate-600">{moneyShort(budget)}</span> : null}
      </div>
      <CardExtras lead={lead} now={now} />

      {/* Acciones rápidas: aparecen al pasar el cursor (o con el foco del teclado). */}
      <div className="zs-quick absolute right-2.5 top-2.5 z-[2] flex items-center gap-0.5 bg-white" onClick={stop} onPointerDown={stop}>
        {phone ? (
          <>
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label={`Escribir por WhatsApp a ${lead.name}`} className={iconBtn}>
              <ChannelIcon channel="whatsapp" className="h-3.5 w-3.5" />
            </a>
            <a href={`tel:${lead.phone.replace(/[^+0-9]/g, "")}`} title="Llamar" aria-label={`Llamar a ${lead.name}`} className={iconBtn}>
              <Phone className="h-3.5 w-3.5" strokeWidth={2} />
            </a>
          </>
        ) : null}
        {nextStageName ? (
          <button
            type="button"
            onClick={() => onAdvance(lead.id)}
            title={`Avanzar a ${nextStageName}`}
            aria-label={`Avanzar a ${nextStageName}`}
            className="grid h-6 w-6 place-items-center rounded-md bg-slate-900 text-white transition-transform duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] hover:scale-110"
          >
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
        ) : null}
        <div className="relative" ref={menuRef}>
          <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-label="Más acciones" aria-haspopup="menu" aria-expanded={menuOpen} className={iconBtn}>
            <Ellipsis className="h-4 w-4" strokeWidth={2} />
          </button>
          {menuOpen ? (
            <div role="menu" className="zs-glass-strong zs-pop-menu absolute right-0 top-8 z-20 w-48 rounded-2xl p-1" style={{ "--ox": "100%" } as CSSProperties}>
              {extras ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void extras.quickTask(lead);
                    }}
                    className="zs-pop-item flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-700 hover:bg-white"
                  >
                    <ListTodo className="h-3.5 w-3.5" strokeWidth={2} />
                    Tarea para hoy
                  </button>
                  <form
                    className="zs-pop-item flex items-center gap-1.5 rounded-xl px-2.5 py-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void extras.quickTag(lead, tagging);
                      setTagging("");
                      setMenuOpen(false);
                    }}
                  >
                    <Tag className="h-3.5 w-3.5 shrink-0 text-slate-500" strokeWidth={2} />
                    <input value={tagging} onChange={(e) => setTagging(e.target.value)} maxLength={40} placeholder="Etiquetar…" aria-label="Agregar etiqueta" className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs outline-none focus:border-accent" />
                  </form>
                  <div className="mx-2 my-0.5 h-px bg-slate-200/70" />
                </>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onArchive(lead.id);
                }}
                className="zs-pop-item flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-700 hover:bg-white"
              >
                <Archive className="h-3.5 w-3.5" strokeWidth={2} />
                Archivar
              </button>
              {can("LEADS", "delete") ? (
              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  setMenuOpen(false);
                  if (await confirmDialog({ title: "Eliminar este interesado", message: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" })) onDelete(lead.id);
                }}
                className="zs-pop-item flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-danger hover:bg-danger-soft"
                style={{ "--k": 1 } as CSSProperties}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                Eliminar
              </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default memo(KanbanCard);
