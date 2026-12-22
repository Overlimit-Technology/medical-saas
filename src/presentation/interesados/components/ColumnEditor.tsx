"use client";

/**
 * Etapas y ajustes del embudo activo: nombre del embudo, cuál es el principal, sus etapas (orden,
 * color y probabilidad de cierre para el pronóstico) y eliminarlo si está vacío.
 * La probabilidad es opcional: si no se pone, se estima por el lugar de la etapa (y se muestra así).
 */
import { useMemo, useState, type DragEvent } from "react";
import { GripVertical, Star, Trash2, X } from "lucide-react";
import type { LeadPipeline, PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { useAlert, useConfirm } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { stageKindOf, stageProbabilities } from "../leadInsights";

type ApiResult = { ok: boolean; error?: string };

type Props = {
  pipeline: LeadPipeline | null;
  pipelinesCount: number;
  columns: PipelineColumn[];
  onAdd: (name: string, color: string, probability?: number | null) => void;
  onUpdate: (id: string, name: string, color: string, probability?: number | null) => void;
  onDelete: (id: string) => void;
  onReorder: (columns: PipelineColumn[]) => void;
  onRenamePipeline: (name: string) => Promise<ApiResult>;
  onSetDefault: () => Promise<ApiResult>;
  onDeletePipeline: () => Promise<ApiResult>;
  onClose: () => void;
  /** En Configuración: se muestra en la página, no como ventana. */
  inline?: boolean;
};

const PRESET_COLORS = [
  "#818cf8", "#6366f1", "#8b5cf6", "#a78bfa",
  "#3b82f6", "#60a5fa", "#06b6d4", "#14b8a6",
  "#10b981", "#22c55e", "#84cc16", "#eab308",
  "#f59e0b", "#f97316", "#ef4444", "#ec4899",
  "#6b7280", "#9ca3af", "#1a1a1a", "#78716c",
];

const input = "h-9 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none transition focus:border-accent focus:ring-[3px] focus:ring-accent/20";

const parseProbability = (raw: string): number | null | undefined => {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : undefined;
};

export default function ColumnEditor({ pipeline, pipelinesCount, columns, onAdd, onUpdate, onDelete, onReorder, onRenamePipeline, onSetDefault, onDeletePipeline, onClose, inline = false }: Props) {
  const confirmDialog = useConfirm();
  const alertDialog = useAlert();
  const [pipelineName, setPipelineName] = useState(pipeline?.name ?? "");
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#818cf8");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Probabilidad que se ve en cada etapa: la propia o la estimada (en gris).
  const estimated = useMemo(() => stageProbabilities(columns.map((c) => ({ ...c, probability: null }))), [columns]);

  const handleAdd = () => {
    if (!newName.trim()) return;
    onAdd(newName.trim(), newColor);
    setNewName("");
  };

  const startEdit = (col: PipelineColumn) => {
    setEditingId(col.id);
    setEditName(col.name);
    setEditColor(col.color);
  };

  const saveEdit = () => {
    const col = columns.find((c) => c.id === editingId);
    if (col && editName.trim()) onUpdate(col.id, editName.trim(), editColor);
    setEditingId(null);
  };

  const saveProbability = (col: PipelineColumn, raw: string) => {
    const next = parseProbability(raw);
    if (next === undefined || next === (col.probability ?? null)) return;
    onUpdate(col.id, col.name, col.color, next);
  };

  const handleDragOver = (e: DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === idx) return;
    const reordered = [...columns];
    const [moved] = reordered.splice(dragIdx, 1);
    reordered.splice(idx, 0, moved);
    onReorder(reordered);
    setDragIdx(idx);
  };

  const run = async (fn: () => Promise<ApiResult>) => {
    setError(null);
    const res = await fn();
    if (!res.ok) setError(res.error ?? "No se pudo guardar.");
    return res.ok;
  };

  const content = (
        <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
          {/* Embudo */}
          {pipeline ? (
            <section className="flex flex-col gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{inline ? "Nombre de este proceso" : "Embudo"}</p>
              <div className="flex gap-2">
                <input
                  value={pipelineName}
                  onChange={(e) => setPipelineName(e.target.value)}
                  onBlur={() => pipelineName.trim() && pipelineName.trim() !== pipeline.name && void run(() => onRenamePipeline(pipelineName.trim()))}
                  onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                  maxLength={60}
                  aria-label="Nombre del embudo"
                  className={cn(input, "min-w-0 flex-1")}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-500">
                {pipeline.isDefault ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-mist px-2.5 py-1 font-medium text-accent-strong">
                    <Star className="h-3.5 w-3.5" strokeWidth={2} /> Principal: aquí llegan los interesados de eventos e integraciones
                  </span>
                ) : (
                  <>
                    <button type="button" onClick={() => void run(onSetDefault)} className={btnClass("quiet", "sm", "!h-8")}>
                      <Star className="h-3.5 w-3.5" strokeWidth={2} /> Marcar como principal
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!(await confirmDialog({ title: `Eliminar el embudo «${pipeline.name}»`, message: "Se eliminan sus etapas. Solo se puede si no tiene interesados.", confirmLabel: "Eliminar", tone: "danger" }))) return;
                        if (await run(onDeletePipeline)) onClose();
                      }}
                      className={btnClass("quiet", "sm", "!h-8 text-danger hover:text-danger")}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Eliminar embudo
                    </button>
                  </>
                )}
                {pipelinesCount > 1 ? null : <span className="text-[12px]">{inline ? "Puedes crear otro arriba, en «Estás editando»." : "Puedes crear otro desde el selector de embudos."}</span>}
              </div>
              {error ? (
                <p role="alert" className="text-[12.5px] text-danger">
                  {error}
                </p>
              ) : null}
            </section>
          ) : null}

          {/* Etapas */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-end justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Etapas</p>
              <p className="text-[11.5px] text-slate-400">Arrastra para ordenar · % de cierre para el pronóstico</p>
            </div>
            {columns.map((col, idx) => {
              const kind = stageKindOf(col);
              return (
                <div
                  key={col.id}
                  draggable={editingId !== col.id}
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => handleDragOver(e, idx)}
                  onDragEnd={() => setDragIdx(null)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-2.5 py-2 transition-opacity",
                    dragIdx === idx && "opacity-50",
                  )}
                >
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" strokeWidth={2} aria-hidden="true" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: editingId === col.id ? editColor : col.color }} />
                  {editingId === col.id ? (
                    <>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        maxLength={60}
                        className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[13px] outline-none focus:border-accent"
                        autoFocus
                      />
                      <input type="color" value={editColor} onChange={(e) => setEditColor(e.target.value)} aria-label="Color" className="h-7 w-7 cursor-pointer rounded-md border border-slate-200" />
                      <button type="button" onClick={saveEdit} className="text-[12px] font-semibold text-accent-strong hover:underline">
                        Guardar
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => startEdit(col)} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-slate-800 hover:text-slate-950" title="Cambiar nombre o color">
                        {col.name}
                      </button>
                      {kind === "open" ? (
                        <label className="flex shrink-0 items-center gap-1 text-[12px] text-slate-500" title="Probabilidad de cierre desde esta etapa">
                          <input
                            key={`${col.id}-${col.probability ?? "auto"}`}
                            type="number"
                            min={0}
                            max={100}
                            inputMode="numeric"
                            defaultValue={col.probability ?? ""}
                            placeholder={String(estimated.get(col.id) ?? "")}
                            onBlur={(e) => saveProbability(col, e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                            aria-label={`Probabilidad de cierre de ${col.name}`}
                            className="h-8 w-14 rounded-lg border border-slate-200 bg-white px-2 text-right text-[12.5px] tabular-nums text-slate-800 outline-none placeholder:text-slate-400 focus:border-accent"
                          />
                          %
                        </label>
                      ) : (
                        <span className="shrink-0 text-[12px] text-slate-400">{kind === "won" ? "100% · cierre" : "0% · fuera"}</span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          if (columns.length <= 1) {
                            await alertDialog({ title: "No se puede eliminar", message: "El embudo debe tener al menos una etapa." });
                            return;
                          }
                          if (await confirmDialog({ title: `Eliminar la etapa «${col.name}»`, message: "Sus interesados pasan a la primera etapa del embudo.", confirmLabel: "Eliminar", tone: "danger" })) onDelete(col.id);
                        }}
                        aria-label={`Eliminar la etapa ${col.name}`}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </section>

          {/* Nueva etapa */}
          <section className="flex flex-col gap-2 border-t border-slate-100 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Agregar etapa</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAdd();
                }}
                maxLength={60}
                placeholder="Nombre de la etapa"
                className={cn(input, "min-w-0 flex-1")}
              />
              <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} aria-label="Color" className="h-9 w-9 cursor-pointer rounded-xl border border-slate-200" />
              <button type="button" onClick={handleAdd} disabled={!newName.trim()} className={btnClass("primary", "sm", "!h-9")}>
                Agregar
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  aria-label={`Color ${c}`}
                  className={cn("h-5 w-5 rounded-full border-2 transition", newColor === c ? "scale-110 border-accent" : "border-transparent hover:scale-105")}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </section>
        </div>
  );
  if (inline) return <div className="rounded-[22px] border border-slate-200/70 bg-white">{content}</div>;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="zs-overlay-in absolute inset-0 bg-[#0d1b2a]/30 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Etapas y ajustes del embudo" className="zs-modal-in relative z-10 flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_30px_80px_-30px_rgba(13,27,42,.5)]">
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-[17px] font-bold tracking-[-0.3px] text-slate-900">Etapas y ajustes</h2>
            <p className="truncate text-[12.5px] text-slate-500">{pipeline ? `Embudo «${pipeline.name}»` : "Embudo"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </header>

        {content}
      </div>
    </div>
  );
}
