"use client";

import { useState, useRef, useEffect } from "react";
import type { Lead } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS, PRIORITY_COLORS } from "@/domain/leads/entities/Lead";
import { useConfirm } from "@/presentation/common/dialogs";

type Props = {
  lead: Lead;
  columnColor: string;
  onClick: () => void;
  onArchive: () => void;
  onDelete: () => void;
};

const TAG_COLORS = [
  { bg: "#ede9fe", text: "#7c3aed" },
  { bg: "#dbeafe", text: "#2563eb" },
  { bg: "#dcfce7", text: "#16a34a" },
  { bg: "#fef3c7", text: "#d97706" },
  { bg: "#fce7f3", text: "#db2777" },
  { bg: "#e0e7ff", text: "#4f46e5" },
  { bg: "#ccfbf1", text: "#0d9488" },
  { bg: "#fee2e2", text: "#dc2626" },
];

function getTagColor(tag: string) {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

function getInitials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
}

const CHANNEL_ICONS: Record<string, string> = {
  instagram: "IG", whatsapp: "WA", facebook: "FB", telegram: "TG", tiktok: "TK",
  email: "@", phone: "TEL", website: "WEB", referral: "REF", other: "...",
};

/** Tarjeta del tablero. El arrastre lo maneja KanbanBoard (puntero + GSAP), no el arrastre nativo. */
export default function KanbanCard({ lead, columnColor, onClick, onArchive, onDelete }: Props) {
  const confirmDialog = useConfirm();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const budget = lead.estimatedBudget;
  const initials = getInitials(lead.name || "SN");

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  return (
    <div
      onClick={onClick}
      className="group relative cursor-grab select-none overflow-hidden rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-md active:cursor-grabbing"
    >
      {/* Franja de color de la etapa (al arrastrar toma el color de la columna destino). */}
      <div data-accent className="absolute left-0 top-0 h-full w-1 rounded-l-xl transition-colors duration-300" style={{ backgroundColor: columnColor }} />

      <div className="pl-2">
        {/* Top: name + priority + menu */}
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink leading-snug">{lead.name || "Sin nombre"}</p>
          <div className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white" style={{ backgroundColor: PRIORITY_COLORS[lead.priority] }} title={lead.priority} />
            {/* Context menu button */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}
                className="rounded p-0.5 text-ink-3 opacity-0 transition group-hover:opacity-100 hover:bg-surface-2 hover:text-ink-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-6 z-20 w-36 rounded-lg border border-line bg-surface py-1 shadow-lg" onClick={(e) => e.stopPropagation()}>
                  <button type="button" onClick={() => { setMenuOpen(false); onArchive(); }} className="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-ink-2 hover:bg-surface-2">
                    Archivar
                  </button>
                  <button type="button" onClick={async () => { setMenuOpen(false); if (await confirmDialog({ title: "Eliminar este lead", message: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" })) onDelete(); }} className="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-danger hover:bg-danger-soft">
                    Eliminar
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {lead.company && <p className="mt-1 text-xs text-ink-3 leading-tight">{lead.company}</p>}
        {lead.mainNote && <p className="mt-1.5 line-clamp-2 text-xs text-ink-2 leading-relaxed">{lead.mainNote}</p>}
        {lead.aiScore != null && lead.aiTemperature ? (
          <span
            title={lead.aiSummary ?? "Analisis IA"}
            className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              lead.aiTemperature === "HOT" ? "bg-danger-soft text-danger" : lead.aiTemperature === "WARM" ? "bg-warning-soft text-warning" : "bg-accent-soft text-accent-strong"
            }`}
          >
            IA {lead.aiScore} · {lead.aiTemperature === "HOT" ? "Caliente" : lead.aiTemperature === "WARM" ? "Tibio" : "Frio"}
          </span>
        ) : null}

        {/* Tags */}
        {lead.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {lead.tags.slice(0, 3).map((tag) => {
              const color = getTagColor(tag);
              return <span key={tag} className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: color.bg, color: color.text }}>{tag}</span>;
            })}
            {lead.tags.length > 3 && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-ink-3">+{lead.tags.length - 3}</span>}
          </div>
        )}

        {/* Bottom: channel + budget + avatar */}
        <div className="mt-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink-2">
              {CHANNEL_ICONS[lead.channel] || "?"} <span className="font-normal">{CHANNEL_LABELS[lead.channel]}</span>
            </span>
            {budget !== null && budget > 0 && <span className="text-[11px] font-medium tabular-nums text-ink-2">${budget.toLocaleString("es-CL")}</span>}
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: columnColor }} title={lead.name}>{initials}</div>
        </div>
      </div>
    </div>
  );
}
