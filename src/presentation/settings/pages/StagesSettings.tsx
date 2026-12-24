"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { stageKindOf, stageProbabilities } from "@/presentation/interesados/leadInsights";
import { useLeadsViewModel } from "@/presentation/interesados/LeadsViewModel";
import { Button, Field, IconButton, Input, cn } from "@/presentation/ui";
import ColorPick from "../ColorPick";
import { AutoInput, Choice, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, withCurrent } from "../kit";
import { RowActions } from "../forms/Questions";

const COLORS = ["#818cf8", "#3b82f6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#6b7280"];
const ODDS = [{ value: 10, label: "Muy poco" }, { value: 25, label: "Poco" }, { value: 50, label: "La mitad" }, { value: 75, label: "Bastante" }, { value: 90, label: "Casi seguro" }];

/** Ventas › Etapas de venta: los pasos en orden. Tocar uno abre su nombre y su color. */
export default function StagesSettings() {
  const { state, actions } = useLeadsViewModel();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const [name, setName] = useState("");
  const process = state.activePipeline;
  const guess = useMemo(() => stageProbabilities(state.columns.map((c) => ({ ...c, probability: null }))), [state.columns]);

  if (!state.loaded || !process) {
    return (
      <SettingPage id="stages">
        <SettingWait error={state.loaded ? "No se pudieron cargar tus etapas. Revisa tu conexión e intenta otra vez." : null} onRetry={() => void actions.loadPipeline()} shape="list" />
      </SettingPage>
    );
  }

  const byId = new Map(state.columns.map((c) => [c.id, c]));
  const columns = drag ? drag.order.map((id) => byId.get(id)).filter((c): c is PipelineColumn => Boolean(c)) : state.columns;
  const order = (ids: string[]) => void actions.reorderColumns(ids.map((id) => byId.get(id)!).filter(Boolean));
  const move = (at: number, by: number) => {
    const ids = columns.map((c) => c.id);
    [ids[at], ids[at + by]] = [ids[at + by], ids[at]];
    order(ids);
  };

  /** false = no se cambió: el campo vuelve al nombre de antes. */
  async function rename(c: PipelineColumn, next: string) {
    const clean = next.trim();
    if (!clean || clean === c.name) return false;
    const kind = stageKindOf(c);
    if (kind !== "open" && stageKindOf({ name: clean }) !== kind) {
      const word = kind === "won" ? "Ganado" : "Perdido";
      if (!(await confirm({ title: `¿Quitar la palabra «${word}»?`, message: `Zensya reconoce esta etapa por esa palabra. Sin ella, ${kind === "won" ? "tus ventas dejan de contarse en los reportes" : "los que se perdieron vuelven a contar como abiertos"}. Puedes poner algo más, como «${word} - ${clean}».`, confirmLabel: "Cambiar igual", tone: "danger" }))) return false;
    }
    void actions.updateColumn(c.id, clean, c.color);
    return true;
  }
  async function remove(c: PipelineColumn) {
    if (state.columns.length <= 1) return toast({ message: "Tiene que quedar al menos una etapa.", tone: "error" });
    const first = state.columns.find((x) => x.id !== c.id)?.name;
    if (await confirm({ title: `¿Eliminar «${c.name}»?`, message: `Las personas que están ahí pasan a «${first}».`, confirmLabel: "Eliminar", tone: "danger" })) {
      setOpen(null);
      void actions.deleteColumn(c.id);
    }
  }
  function add() {
    const clean = name.trim();
    if (!clean) return;
    void actions.addColumn(clean, COLORS[state.columns.length % COLORS.length]);
    setName("");
  }

  return (
    <SettingPage id="stages">
      {state.pipelines.length > 1 ? (
        <SettingCard>
          <Choice label="¿Qué proceso quieres cambiar?" value={process.id} options={state.pipelines.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => { setOpen(null); actions.selectPipeline(id); }} />
        </SettingCard>
      ) : null}

      <SettingCard title="Tus etapas, en orden" hint="Toca una para cambiarle el nombre, el color o el lugar.">
        <ItemList label="Etapas">
          {columns.map((c, at) => {
            const kind = stageKindOf(c);
            return (
              <ItemRow
                key={c.id}
                row={{
                  draggable: open !== c.id,
                  onDragStart: () => setDrag({ id: c.id, order: columns.map((x) => x.id) }),
                  onDragOver: (e) => {
                    e.preventDefault();
                    setDrag((d) => {
                      if (!d || d.id === c.id) return d;
                      const ids = d.order.filter((x) => x !== d.id);
                      ids.splice(at, 0, d.id);
                      return ids.join() === d.order.join() ? d : { ...d, order: ids };
                    });
                  },
                  onDragEnd: () => {
                    if (drag) order(drag.order);
                    setDrag(null);
                  },
                  className: cn(drag?.id === c.id && "opacity-50"),
                }}
                open={open === c.id}
                onToggle={() => setOpen(open === c.id ? null : c.id)}
                lead={<><GripVertical className="h-4 w-4 shrink-0 cursor-grab text-ink-3 max-sm:hidden" aria-hidden /><span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden /></>}
                title={c.name}
                detail={kind === "won" ? "Cuenta como venta" : kind === "lost" ? "Cuenta como perdido" : null}
                trailing={
                  <span className="flex items-center gap-0.5 max-sm:hidden">
                    <IconButton icon={ArrowUp} label={`Subir ${c.name}`} disabled={at === 0} onClick={() => move(at, -1)} />
                    <IconButton icon={ArrowDown} label={`Bajar ${c.name}`} disabled={at === columns.length - 1} onClick={() => move(at, 1)} />
                  </span>
                }
              >
                <Field label="Nombre"><AutoInput value={c.name} maxLength={60} onSave={(v) => rename(c, v)} /></Field>
                <div>
                  <p className="mb-2 text-[14px] font-semibold text-ink">Color</p>
                  <ColorPick value={c.color} colors={COLORS} label={`Color de ${c.name}`} onChange={(color) => void actions.updateColumn(c.id, c.name, color)} />
                </div>
                {kind === "open" ? (
                  <Choice
                    label="¿Qué tan probable es que terminen siendo pacientes?"
                    hint="Sirve para estimar cuánto vas a vender. Si no sabes, déjalo en automático."
                    value={c.probability ?? -1}
                    options={[{ value: -1, label: `Automático (${guess.get(c.id) ?? 0} %)` }, ...(c.probability != null ? withCurrent(ODDS, c.probability, (v) => `${v} %`) : ODDS)]}
                    onChange={(v) => void actions.updateColumn(c.id, c.name, c.color, v < 0 ? null : v)}
                  />
                ) : null}
                <RowActions at={at} count={columns.length} onMove={(to) => move(at, to - at)} onRemove={() => void remove(c)} removeLabel="Eliminar etapa" />
              </ItemRow>
            );
          })}
        </ItemList>
        <form className="flex flex-wrap gap-2.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <div className="min-w-[200px] flex-1"><Input aria-label="Nombre de la nueva etapa" placeholder="Nueva etapa: Evaluación agendada" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" variant="secondary" icon={Plus} disabled={!name.trim()}>Agregar</Button>
        </form>
      </SettingCard>

      <Processes process={process} many={state.pipelines.length > 1} actions={actions} />
    </SettingPage>
  );
}

type Vm = ReturnType<typeof useLeadsViewModel>;

/** Casi todas las clínicas usan un solo proceso: por eso va al final y plegado. */
function Processes({ process, many, actions }: { process: NonNullable<Vm["state"]["activePipeline"]>; many: boolean; actions: Vm["actions"] }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(job: Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const res = await job.catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    toast(res.ok ? { message: done, tone: "success" } : { message: res.error ?? "No se guardó. Intenta otra vez.", tone: "error" });
    return res.ok;
  }
  return (
    <details className="zs-glass rounded-[var(--radius-card)] p-6 max-sm:rounded-[20px] max-sm:p-[18px]">
      <summary className="cursor-pointer font-display text-[17px] font-bold text-ink">{many ? `Más opciones de «${process.name}»` : "¿Vendes cosas muy distintas?"}</summary>
      <div className="mt-4 flex flex-col gap-5">
        {many ? (
          <>
            <Field label="Nombre"><AutoInput value={process.name} maxLength={60} onSave={(v) => run(actions.renamePipeline(process.id, v), "Nombre cambiado.")} /></Field>
            {process.isDefault ? (
              <p className="text-[14.5px] text-ink-2">Aquí llegan las personas nuevas.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => void run(actions.setDefaultPipeline(process.id), "Listo: aquí llegarán las personas nuevas.")}>Que las personas nuevas lleguen aquí</Button>
                <Button variant="ghost" icon={Trash2} className="!text-danger" disabled={busy} onClick={async () => { if (await confirm({ title: `¿Eliminar «${process.name}»?`, message: "Se eliminan sus etapas. Solo se puede si no hay nadie adentro.", confirmLabel: "Eliminar", tone: "danger" })) void run(actions.deletePipeline(process.id), "Proceso eliminado."); }}>Eliminar este proceso</Button>
              </div>
            )}
          </>
        ) : null}
        <form className="flex flex-col gap-2" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await run(actions.createPipeline(name.trim(), process.id), "Proceso creado con las mismas etapas."))) setName(""); }}>
          <p className="max-w-[60ch] text-[14.5px] leading-relaxed text-ink-2">Puedes tener otro proceso con sus propias etapas. Por ejemplo, uno para implantes y otro para estética. Parte con las mismas etapas que ves arriba.</p>
          <div className="flex flex-wrap gap-2.5">
            <div className="min-w-[200px] flex-1"><Input aria-label="Nombre del nuevo proceso" placeholder="Implantes" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <Button type="submit" variant="secondary" icon={Plus} loading={busy} disabled={!name.trim()}>Crear proceso</Button>
          </div>
        </form>
      </div>
    </details>
  );
}
