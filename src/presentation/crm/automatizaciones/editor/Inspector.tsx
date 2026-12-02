"use client";

/**
 * Panel derecho del editor de flujos (D-177):
 * - Sin nada elegido: Acciones (catálogo por categoría; clic o arrastre al lienzo), Disparador, Ajustes e Historial.
 * - Con un nodo elegido: sus datos (nombre en el lienzo y campos), duplicar y eliminar.
 */
import { useEffect, useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { AlertTriangle, CheckCircle2, Copy, Search, Trash2, X } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import {
  CATALOG,
  nodeTitle,
  STEP_LABEL,
  type FlowGraph,
  type FlowRunLogEntry,
  type FlowStep,
  type FlowTrigger,
  type GraphNode,
} from "@/lib/crm/flows";
import { crmInput, Field, PanelTabs, Section, Switch } from "../../ui";
import { CONDITION_ICON, SPLIT_ICON, STEP_ICON, STICKY_ICON, TRIGGER_NODE_ICON, WAIT_UNTIL_ICON, type Refs } from "../meta";
import { ConditionFields, SplitFields, StepFields, StickyFields, TriggerFields, WaitUntilFields } from "./fields";

export type CatalogItem = (typeof CATALOG)[number]["items"][number];
export const DRAG_MIME = "application/x-zensya-flow-node";

const itemLabel = (it: CatalogItem) => (it.kind === "condition" ? "Condición" : it.kind === "split" ? "División A/B" : it.kind === "wait_until" ? "Esperar hasta" : it.kind === "sticky" ? "Nota" : STEP_LABEL[it.type]);
const itemIcon = (it: CatalogItem) => (it.kind === "condition" ? CONDITION_ICON : it.kind === "split" ? SPLIT_ICON : it.kind === "wait_until" ? WAIT_UNTIL_ICON : it.kind === "sticky" ? STICKY_ICON : STEP_ICON[it.type]);
const itemHint: Record<string, string> = {
  email: "Correo con enlace de baja, solo con consentimiento",
  notify: "Aviso en la campana del equipo",
  task: "Tarea en Seguimiento",
  move: "Cambia la etapa en Interesados",
  tag: "Suma una etiqueta",
  untag: "Quita una etiqueta",
  assign: "Define el responsable",
  priority: "Baja, media, alta o urgente",
  note: "Nota en la ficha del interesado",
  wait: "Horas o días antes de seguir",
  condition: "Sigue por Sí o por No",
  split: "Reparte al azar entre A y B",
  wait_until: "Espera una respuesta o un cambio",
  sticky: "Nota para explicar el flujo",
  enroll_flow: "Lo suma a otro flujo",
  exit_flow: "Lo saca de otros flujos",
  webhook: "Avisa a otra herramienta",
};

type Tab = "actions" | "trigger" | "settings" | "history";

export default function Inspector(props: {
  graph: FlowGraph;
  trigger: FlowTrigger;
  selected: GraphNode | null;
  refs: Refs;
  emailEnabled: boolean;
  name: string;
  allowReentry: boolean;
  flowId: string;
  onTrigger: (t: FlowTrigger) => void;
  onNode: (n: GraphNode) => void;
  onAdd: (it: CatalogItem) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onDeselect: () => void;
  onName: (v: string) => void;
  onReentry: (v: boolean) => void;
  onDeleteFlow: () => void;
  onRestore: (v: { name: string; trigger: FlowTrigger; graph: FlowGraph }) => void;
}) {
  const [tab, setTab] = useState<Tab>("actions");
  const { selected } = props;
  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-slate-200/80 bg-white/95 backdrop-blur">
      {selected ? (
        <NodePanel {...props} node={selected} />
      ) : (
        <>
          <div className="px-4 pt-4">
            <p className="mb-3 font-display text-[15px] font-bold text-slate-900">Editor del flujo</p>
            <PanelTabs
              label="Panel del editor"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "actions", label: "Acciones" },
                { id: "trigger", label: "Disparador" },
                { id: "settings", label: "Ajustes" },
                { id: "history", label: "Historial" },
              ]}
            />
          </div>
          <div key={tab} className="zs-in min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            {tab === "actions" ? <Catalog onAdd={props.onAdd} /> : null}
            {tab === "trigger" ? <TriggerFields trigger={props.trigger} refs={props.refs} onChange={props.onTrigger} /> : null}
            {tab === "settings" ? (
              <div className="flex flex-col gap-4">
                <Field label="Nombre del flujo">
                  <input className={crmInput} maxLength={80} value={props.name} onChange={(e) => props.onName(e.target.value)} />
                </Field>
                <label className="flex items-start gap-2.5 text-[13px] text-slate-700">
                  <Switch checked={props.allowReentry} onChange={props.onReentry} label="Permitir que vuelva a entrar" />
                  <span>
                    Puede repetirse
                    <span className="block text-[12px] text-slate-500">Si está apagado, cada interesado pasa una sola vez por este flujo.</span>
                  </span>
                </label>
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-600">
                  Los pasos se hacen en nombre de quien activa el flujo. Si un interesado se archiva o se vuelve paciente, sale del flujo. Lo que mueve un flujo no dispara otros flujos.
                </p>
                <Versions flowId={props.flowId} onRestore={props.onRestore} />
                <button type="button" className={btnClass("danger", "sm", "!h-9 self-start")} onClick={props.onDeleteFlow}>
                  <Trash2 className="h-4 w-4" strokeWidth={1.9} /> Eliminar flujo
                </button>
              </div>
            ) : null}
            {tab === "history" ? <History flowId={props.flowId} graph={props.graph} /> : null}
          </div>
        </>
      )}
    </aside>
  );
}

function Catalog({ onAdd }: { onAdd: (it: CatalogItem) => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return CATALOG.map((g) => ({ ...g, items: g.items.filter((it) => !t || itemLabel(it).toLowerCase().includes(t)) })).filter((g) => g.items.length);
  }, [q]);
  return (
    <>
      <label className="mb-1.5 flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15">
        <Search className="h-4 w-4 text-slate-400" strokeWidth={1.9} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar acción" aria-label="Buscar acción" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-slate-400" />
      </label>
      <p className="mb-3 text-[11.5px] text-slate-400">Haz clic o arrastra una acción al lienzo.</p>
      {groups.map((g) => (
        <Section key={g.group} title={g.group}>
          <ul className="flex flex-col gap-1.5">
            {g.items.map((it, i) => {
              const Icon = itemIcon(it);
              const key = it.kind === "step" ? it.type : it.kind;
              return (
                <li key={key} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(e: DragEvent) => {
                      e.dataTransfer.setData(DRAG_MIME, JSON.stringify(it));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => onAdd(it)}
                    className="group flex w-full cursor-grab items-center gap-3 rounded-[12px] border border-slate-200/80 bg-white px-3 py-2 text-left transition hover:-translate-y-px hover:border-accent/60 hover:shadow-[0_8px_18px_-14px_rgba(13,27,42,.5)] active:cursor-grabbing"
                  >
                    <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[10px]", it.kind === "step" && it.type !== "wait" ? "bg-accent-mist text-accent-strong" : "bg-slate-100 text-slate-600")}>
                      <Icon className="h-4 w-4" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-slate-800">{itemLabel(it)}</span>
                      <span className="block truncate text-[11.5px] text-slate-500">{itemHint[key]}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      ))}
    </>
  );
}

function NodePanel(props: Parameters<typeof Inspector>[0] & { node: GraphNode }) {
  const { node: n } = props;
  const Icon = n.kind === "trigger" ? TRIGGER_NODE_ICON : n.kind === "condition" ? CONDITION_ICON : n.kind === "split" ? SPLIT_ICON : n.kind === "wait_until" ? WAIT_UNTIL_ICON : n.kind === "sticky" ? STICKY_ICON : STEP_ICON[n.step.type as FlowStep["type"]];
  return (
    <>
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
        <span className={cn("grid h-10 w-10 place-items-center rounded-[12px]", n.kind === "trigger" ? "bg-accent text-white" : "bg-accent-mist text-accent-strong")}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">{n.kind === "trigger" ? "Disparador" : n.kind === "step" ? "Acción" : "Lógica"}</p>
          <p className="truncate font-display text-[15px] font-bold text-slate-900">{nodeTitle(n)}</p>
        </div>
        <button type="button" aria-label="Cerrar" onClick={props.onDeselect} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div key={n.id} className="zs-in min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-4">
          {n.kind !== "trigger" && n.kind !== "sticky" ? (
            <Field label="Nombre en el lienzo (opcional)">
              <input className={crmInput} maxLength={60} value={n.label ?? ""} placeholder={nodeTitle({ ...n, label: undefined })} onChange={(e) => props.onNode({ ...n, label: e.target.value || undefined })} />
            </Field>
          ) : null}
          {n.kind === "trigger" ? <TriggerFields trigger={props.trigger} refs={props.refs} onChange={props.onTrigger} /> : null}
          {n.kind === "step" ? <StepFields step={n.step as FlowStep} refs={props.refs} emailEnabled={props.emailEnabled} onChange={(s) => props.onNode({ ...n, step: s })} /> : null}
          {n.kind === "condition" ? <ConditionFields cond={n.cond} refs={props.refs} onChange={(cond) => props.onNode({ ...n, cond })} /> : null}
          {n.kind === "split" ? <SplitFields percentA={n.percentA} onChange={(percentA) => props.onNode({ ...n, percentA })} /> : null}
          {n.kind === "wait_until" ? <WaitUntilFields cond={n.cond} days={n.days} refs={props.refs} onChange={(cond, days) => props.onNode({ ...n, cond, days })} /> : null}
          {n.kind === "sticky" ? <StickyFields text={n.text} color={n.color} onChange={(text, color) => props.onNode({ ...n, text, color })} /> : null}
        </div>
      </div>
      {n.kind !== "trigger" ? (
        <div className="flex gap-1.5 border-t border-slate-100 px-4 py-3">
          <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => props.onDuplicate(n.id)}>
            <Copy className="h-4 w-4" strokeWidth={1.9} /> Duplicar
          </button>
          <button type="button" className={btnClass("danger", "sm", "!h-9")} onClick={() => props.onDelete(n.id)}>
            <Trash2 className="h-4 w-4" strokeWidth={1.9} /> Eliminar
          </button>
        </div>
      ) : null}
    </>
  );
}

type Version = { id: string; name: string; trigger: FlowTrigger; graph: FlowGraph | null; by: string | null; at: string };
function Versions({ flowId, onRestore }: { flowId: string; onRestore: (v: { name: string; trigger: FlowTrigger; graph: FlowGraph }) => void }) {
  const [items, setItems] = useState<Version[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/crm/flows/${flowId}/versions`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ok?: boolean; items?: Version[] }) => alive && setItems(d.ok && d.items ? d.items : []))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [flowId]);
  return (
    <Section title="Versiones">
      {!items ? <p className="text-[12.5px] text-slate-400">Cargando…</p> : null}
      {items && !items.length ? <p className="text-[12.5px] text-slate-500">Se guarda una versión cada vez que activas el flujo o lo guardas activo.</p> : null}
      <ul className="flex flex-col gap-1.5">
        {items?.map((v, i) => (
          <li key={v.id} className="flex items-center gap-2 rounded-xl border border-slate-200/80 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-semibold text-slate-800">{i === 0 ? "Última versión" : v.name}</span>
              <span className="block truncate text-[11.5px] text-slate-500">{new Date(v.at).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{v.by ? ` · ${v.by}` : ""}</span>
            </span>
            {v.graph ? (
              <button type="button" className={btnClass("ghost", "sm", "!h-7 !px-2 !text-[12px]")} onClick={() => onRestore({ name: v.name, trigger: v.trigger, graph: v.graph! })}>
                Restaurar
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

type Run = { id: string; status: string; log: FlowRunLogEntry[]; createdAt: string; nextAt: string | null; lead: { id: string; name: string } };
const RUN_LABEL: Record<string, { label: string; tone: string }> = {
  waiting: { label: "Esperando", tone: "bg-accent-mist text-accent-strong" },
  running: { label: "En curso", tone: "bg-accent-mist text-accent-strong" },
  done: { label: "Completado", tone: "bg-success-soft text-success" },
  failed: { label: "Con error", tone: "bg-red-50 text-red-700" },
  cancelled: { label: "Salió", tone: "bg-slate-100 text-slate-500" },
};
const when = (iso: string) => new Date(iso).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function History({ flowId, graph }: { flowId: string; graph: FlowGraph }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/crm/flows/${flowId}/runs`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ok?: boolean; items?: Run[]; error?: string }) => alive && (d.ok && d.items ? setRuns(d.items) : setError(d.error || "No se pudo cargar el historial.")))
      .catch(() => alive && setError("No se pudo cargar el historial."));
    return () => {
      alive = false;
    };
  }, [flowId]);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  if (error) return <p className="text-[13px] text-red-600">{error}</p>;
  if (!runs) return <p className="text-[13px] text-slate-400">Cargando…</p>;
  if (!runs.length) return <p className="text-[13px] text-slate-500">Nadie ha entrado todavía. Cuando se cumpla el disparador, aparecerá aquí.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {runs.map((r, i) => {
        const st = RUN_LABEL[r.status] ?? RUN_LABEL.cancelled;
        const isOpen = openId === r.id;
        return (
          <li key={r.id} className="zs-row-in rounded-[14px] border border-slate-200/80 bg-white" style={{ "--k": i } as CSSProperties}>
            <button type="button" onClick={() => setOpenId(isOpen ? null : r.id)} aria-expanded={isOpen} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-slate-900">{r.lead.name || "Interesado sin nombre"}</span>
                <span className="text-[11.5px] text-slate-500">
                  {when(r.createdAt)}
                  {r.status === "waiting" && r.nextAt ? ` · sigue el ${when(r.nextAt)}` : ""}
                </span>
              </span>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", st.tone)}>{st.label}</span>
            </button>
            {isOpen ? (
              <ol className="zs-in flex flex-col gap-1.5 border-t border-slate-100 px-3 py-2.5">
                {r.log.length ? (
                  r.log.map((e, j) => {
                    const node = e.node ? byId.get(e.node) : undefined;
                    return (
                      <li key={j} className="flex items-start gap-2 text-[12px]">
                        {e.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />}
                        <span className="min-w-0 flex-1 text-slate-700">
                          {node ? <span className="text-slate-400">{nodeTitle(node)} — </span> : null}
                          {e.note}
                        </span>
                      </li>
                    );
                  })
                ) : (
                  <li className="text-[12px] text-slate-400">Sin pasos todavía.</li>
                )}
              </ol>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
