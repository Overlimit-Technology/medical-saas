"use client";

import { useState } from "react";
import type { Lead, DoctorOption } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS, PRIORITY_LABELS, PRIORITY_COLORS } from "@/domain/leads/entities/Lead";
import type { LeadPipeline, PipelineColumn } from "@/domain/leads/entities/Pipeline";
import LeadChat from "./LeadChat";
import LeadAiInsight from "./LeadAiInsight";
import { useConfirm } from "@/presentation/common/dialogs";
import { ENGAGEMENT_TIER_LABEL, ENGAGEMENT_TIER_TONE, leadEngagement } from "@/lib/crm/engagement";
import { ago, calendarDay, daysInStage, lastTouchAt, nextStepOf, STALLED_DAYS, stageKindOf } from "../leadInsights";

type Props = {
  lead: Lead;
  columns: PipelineColumn[];
  doctors: DoctorOption[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onConvert: () => void;
  onMoveLead: (leadId: string, toColumnId: string) => void;
  /** Embudos de la sede: con más de uno, el interesado se puede pasar a otro. */
  pipelines?: LeadPipeline[];
  pipelineId?: string | null;
  onMoveToPipeline?: (leadId: string, pipelineId: string) => void;
  onAddNote: (leadId: string, text: string) => void;
  onAddMessage: (leadId: string, text: string, direction: "inbound" | "outbound") => void;
};

type Tab = "info" | "activity" | "notes" | "chat";

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("es-CL", { day: "numeric", month: "short", year: undefined }) +
    ", " + d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
}

export default function LeadDetailPanel({ lead, columns, doctors, onClose, onEdit, onDelete, onArchive, onConvert, onMoveLead, pipelines = [], pipelineId = null, onMoveToPipeline, onAddNote, onAddMessage }: Props) {
  const confirmDialog = useConfirm();
  const [tab, setTab] = useState<Tab>("info");
  const [noteText, setNoteText] = useState("");

  const currentCol = columns.find((c) => c.id === lead.columnId);
  const assignedDoctor = doctors.find((d) => d.id === lead.assignedDoctorId);
  const now = new Date();
  const touch = lastTouchAt(lead);
  const step = nextStepOf(lead, now);
  // Puntuación de interacción (mensajes, notas y avances, con decaimiento) y días en la etapa.
  const engagement = leadEngagement(lead, now);
  const inStage = daysInStage(lead, now);
  const stalled = stageKindOf(currentCol) === "open" && inStage > STALLED_DAYS;

  const handleAddNote = () => {
    if (!noteText.trim()) return;
    onAddNote(lead.id, noteText.trim());
    setNoteText("");
  };

  const phoneClean = lead.phone.replace(/[^+0-9]/g, "");

  const tabClass = (t: Tab) =>
    `px-3 py-1.5 text-[11px] font-medium transition rounded-md ${
      tab === t ? "bg-accent text-on-accent" : "text-ink-3 hover:text-ink-2 hover:bg-surface-2"
    }`;

  const stageIndex = columns.findIndex((c) => c.id === lead.columnId);

  return (
    <div className="zs-drawer-in absolute inset-y-0 right-0 z-30 flex w-full max-w-md flex-col overflow-hidden rounded-l-[22px] border-l border-line bg-surface shadow-[0_24px_60px_-20px_rgba(13,27,42,.45)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-base font-semibold text-ink">{lead.name || "Sin nombre"}</h2>
            {lead.converted && <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">Convertido</span>}
            {lead.archived && <span className="rounded-full bg-line px-2 py-0.5 text-[10px] font-bold text-ink-2">Archivado</span>}
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${ENGAGEMENT_TIER_TONE[engagement.tier]}`}
              title="Puntuación de interacción: mensajes, notas y avances de etapa; pierde la mitad cada 14 días sin novedades"
            >
              {engagement.score} · {ENGAGEMENT_TIER_LABEL[engagement.tier]}
            </span>
          </div>
          {lead.company && <p className="truncate text-xs text-ink-3">{lead.company}</p>}
        </div>
        <div className="ml-3 flex items-center gap-1.5">
          <button type="button" onClick={onEdit} className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:bg-surface-2">Editar</button>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="ml-1 rounded-lg p-1 text-ink-3 hover:bg-surface-2 hover:text-ink-2">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
      </div>

      {/* Etapa: un tramo por etapa; al cambiarla, los tramos se llenan en ola hasta la nueva. */}
      <div className="shrink-0 border-b border-line px-5 py-3">
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-3">
            Etapa
            {pipelines.length > 1 && onMoveToPipeline ? (
              <select
                value={pipelineId ?? ""}
                onChange={(e) => e.target.value && e.target.value !== pipelineId && onMoveToPipeline(lead.id, e.target.value)}
                aria-label="Embudo del interesado"
                title="Pasar a otro embudo (a su primera etapa)"
                className="min-w-0 max-w-[150px] truncate rounded-md border border-transparent bg-transparent py-0.5 text-[11px] font-semibold normal-case tracking-normal text-ink-2 outline-none hover:border-line focus:border-accent"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : null}
          </p>
          {currentCol ? (
            <span key={currentCol.id} className="zs-pop-item inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: currentCol.color }} />
              {currentCol.name}
              <span className={`font-normal ${stalled ? "text-[#a14806]" : "text-ink-3"}`} title={stalled ? `Estancado: más de ${STALLED_DAYS} días en esta etapa` : undefined}>
                · {inStage === 0 ? "desde hoy" : `${inStage} d`}
                {stalled ? " · estancado" : ""}
              </span>
            </span>
          ) : null}
        </div>
        <div className="flex gap-1" role="radiogroup" aria-label="Cambiar etapa">
          {columns.map((c, i) => {
            const reached = stageIndex >= 0 && i <= stageIndex;
            const current = c.id === lead.columnId;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={current}
                aria-label={c.name}
                title={`Mover a ${c.name}`}
                onClick={() => !current && onMoveLead(lead.id, c.id)}
                className="group flex min-w-0 flex-1 flex-col gap-1 rounded-md py-1 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <span
                  className={`block h-2 w-full rounded-full transition-[background-color,transform] duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)] group-hover:scale-y-150 ${current ? "scale-y-150" : ""}`}
                  style={{ backgroundColor: reached ? c.color : "rgb(var(--rd-line))", transitionDelay: `${i * 45}ms` }}
                />
                <span className={`truncate text-left text-[10px] ${current ? "font-semibold text-ink" : "text-ink-3 group-hover:text-ink-2"}`}>{c.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex shrink-0 flex-wrap gap-2 border-b border-line px-5 py-2.5">
        {phoneClean && (
          <>
            <a href={`tel:${phoneClean}`} className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:bg-surface-2">Llamar</a>
            <a href={`https://wa.me/${phoneClean.replace("+", "")}`} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-success/30 px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success-soft">WhatsApp</a>
          </>
        )}
        <a href="/agenda" className="rounded-lg border border-accent/30 px-2.5 py-1 text-[11px] font-medium text-accent-strong hover:bg-accent-soft">Agendar</a>
        {!lead.converted && (
          <button type="button" onClick={onConvert} className="rounded-lg border border-accent/30 px-2.5 py-1 text-[11px] font-medium text-accent-strong hover:bg-accent-soft">Convertir a paciente</button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex shrink-0 gap-1 border-b border-line px-5 py-2">
        <button type="button" onClick={() => setTab("info")} className={tabClass("info")}>Info</button>
        <button type="button" onClick={() => setTab("activity")} className={tabClass("activity")}>
          Actividad {lead.activities.length > 0 && <span className="ml-1 tabular-nums">({lead.activities.length})</span>}
        </button>
        <button type="button" onClick={() => setTab("notes")} className={tabClass("notes")}>
          Notas {lead.notes.length > 0 && <span className="ml-1 tabular-nums">({lead.notes.length})</span>}
        </button>
        <button type="button" onClick={() => setTab("chat")} className={tabClass("chat")}>Chat</button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {tab === "info" && (
          <div className="space-y-4 p-5">
            {/* Key info */}
            <div className="rounded-xl border border-line bg-surface-2 p-4">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-ink-3">Información</p>
              <div className="grid grid-cols-2 gap-3">
                <InfoRow label="Telefono" value={lead.phone} mono />
                <InfoRow label="Email" value={lead.email} />
                <InfoRow label="Origen" value={CHANNEL_LABELS[lead.channel]} />
                <InfoRow label="Empresa" value={lead.company} />
                <InfoRow label="Sector" value={lead.sector} />
                <InfoRow label="Presupuesto" value={lead.estimatedBudget ? `$${lead.estimatedBudget.toLocaleString("es-CL")}` : "—"} mono />
                <InfoRow label="Medico" value={assignedDoctor ? `${assignedDoctor.name}${assignedDoctor.specialty ? ` (${assignedDoctor.specialty})` : ""}` : "—"} />
                <InfoRow label="Seguimiento" value={lead.followUpDate ? calendarDay(lead.followUpDate).toLocaleDateString("es-CL") : "—"} />
              </div>
            </div>

            {/* Contacto y próximo paso + Prioridad */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-ink-3">Último contacto</p>
                <p className="text-xs font-medium text-ink">{touch ? ago(touch, now) : "Sin mensajes ni notas"}</p>
                <p className={`mt-1 text-[11px] font-medium ${step.tone === "overdue" ? "text-danger" : step.tone === "today" ? "text-warning" : "text-ink-3"}`}>{step.label}</p>
              </div>
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-ink-3">Prioridad</p>
                <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: PRIORITY_COLORS[lead.priority] }} />
                  <span className="text-xs font-medium" style={{ color: PRIORITY_COLORS[lead.priority] }}>{PRIORITY_LABELS[lead.priority]}</span>
                </div>
              </div>
            </div>

            {/* Tags */}
            {lead.tags.length > 0 && (
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-3">Etiquetas</p>
                <div className="flex flex-wrap gap-1.5">
                  {lead.tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-strong">{tag}</span>
                  ))}
                </div>
              </div>
            )}

            <LeadAiInsight lead={lead} />

            {/* Main note */}
            {lead.mainNote && (
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-ink-3">Nota Principal</p>
                <p className="rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-ink-2">{lead.mainNote}</p>
              </div>
            )}

            {/* Metadata */}
            <div className="text-[10px] tabular-nums text-ink-3">
              <p>Creado: {new Date(lead.createdAt).toLocaleString("es-CL")}</p>
              <p>Actualizado: {new Date(lead.updatedAt).toLocaleString("es-CL")}</p>
            </div>

            {/* Archive / Delete */}
            <div className="flex gap-2 border-t border-line pt-4">
              <button type="button" onClick={onArchive} className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-ink-2 hover:bg-surface-2">
                {lead.archived ? "Desarchivar" : "Archivar"}
              </button>
              <button type="button" onClick={async () => { if (await confirmDialog({ title: "Eliminar este lead", message: "Se eliminara de forma permanente.", confirmLabel: "Eliminar", tone: "danger" })) onDelete(); }} className="rounded-lg border border-danger/30 px-3 py-1.5 text-[11px] font-medium text-danger hover:bg-danger-soft">Eliminar</button>
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div className="p-5">
            {lead.activities.length === 0 && (
              <p className="py-8 text-center text-xs text-ink-3">Sin actividad registrada</p>
            )}
            <div className="relative space-y-0">
              {lead.activities.map((act, i) => (
                <div key={act.id} className="relative flex gap-3 pb-4">
                  {/* Timeline line */}
                  {i < lead.activities.length - 1 && (
                    <div className="absolute left-[7px] top-5 h-full w-px bg-line" />
                  )}
                  {/* Dot */}
                  <div className={`mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 ${
                    act.type === "moved" ? "border-accent bg-accent-soft" :
                    act.type === "converted" ? "border-emerald-400 bg-success-soft" :
                    act.type === "archived" ? "border-ink-3 bg-surface-2" :
                    act.type === "created" ? "border-accent bg-accent-soft" :
                    "border-line bg-surface-2"
                  }`} />
                  {/* Content */}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-ink">
                      {act.type === "moved" && <>Movido de <strong>{act.fromValue}</strong> a <strong>{act.toValue}</strong></>}
                      {act.type === "created" && <>Interesado creado</>}
                      {act.type === "converted" && <>Convertido a paciente</>}
                      {act.type === "archived" && <>Archivado</>}
                      {act.type === "unarchived" && <>Desarchivado</>}
                    </p>
                    <p className="mt-0.5 text-[10px] tabular-nums text-ink-3">
                      {formatDate(act.createdAt)}
                      {act.userName && <> &middot; {act.userName}</>}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "notes" && (
          <div className="p-5">
            <div className="mb-4">
              <textarea
                value={noteText} onChange={(e) => setNoteText(e.target.value)}
                placeholder="Escribir nueva nota..."
                rows={2}
                className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-xs outline-none placeholder:text-ink-3 focus:border-accent"
              />
              <div className="mt-1.5 flex justify-end">
                <button type="button" onClick={handleAddNote} disabled={!noteText.trim()}
                  className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-medium text-on-accent transition hover:brightness-95 disabled:bg-line disabled:text-ink-3">
                  Agregar nota
                </button>
              </div>
            </div>

            {lead.notes.length === 0 && <p className="py-8 text-center text-xs text-ink-3">Sin notas</p>}
            <div className="space-y-2">
              {lead.notes.map((note) => (
                <div key={note.id} className="rounded-lg border border-line bg-surface-2 p-3">
                  <p className="text-xs leading-relaxed text-ink-2">{note.text}</p>
                  <p className="mt-1 text-[10px] tabular-nums text-ink-3">{formatDate(note.createdAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "chat" && (
          <LeadChat lead={lead} onSendMessage={(text, direction) => onAddMessage(lead.id, text, direction)} />
        )}
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-medium uppercase tracking-wider text-ink-3">{label}</p>
      <p className={`mt-0.5 text-xs font-medium text-ink ${mono ? "tabular-nums" : ""}`}>{value || "—"}</p>
    </div>
  );
}
