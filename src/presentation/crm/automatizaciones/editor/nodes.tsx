"use client";

/**
 * Nodos y conexiones del lienzo de Automatizaciones (D-177), con el diseño de Zensya: tarjetas blancas,
 * ícono en un cuadro turquesa suave, puertos pequeños y salidas con nombre (Sí/No, A/B).
 * En un flujo activo un pulso recorre las conexiones (sobrio: un punto, no una línea entera).
 */
import { memo } from "react";
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, Position, useReactFlow, type EdgeProps, type NodeProps } from "@xyflow/react";
import { AlertCircle, X } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { nodeTitle, PORT_LABEL, PORTS_OF, type GraphNode, type Port, type StepType } from "@/lib/crm/flows";
import { CONDITION_ICON, SPLIT_ICON, STEP_ICON, STICKY_ICON, TRIGGER_NODE_ICON, WAIT_UNTIL_ICON } from "../meta";
import { STICKY_BG } from "./fields";

export type NodeStats = { passed: number; failed: number; waiting: number };
export type FlowNodeData = { node: GraphNode; sentence: string; incomplete: boolean; stats: NodeStats | null; active: boolean };
export type FlowEdgeData = { port: Port; active: boolean; onDelete: (id: string) => void };

export const NODE_WIDTH = 264;

function iconFor(n: GraphNode) {
  if (n.kind === "trigger") return TRIGGER_NODE_ICON;
  if (n.kind === "condition") return CONDITION_ICON;
  if (n.kind === "split") return SPLIT_ICON;
  if (n.kind === "wait_until") return WAIT_UNTIL_ICON;
  if (n.kind === "sticky") return STICKY_ICON;
  return STEP_ICON[n.step.type as StepType];
}

const handleClass = "!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400 transition-colors hover:!bg-[rgb(var(--rd-accent-strong))]";

export const FlowNode = memo(function FlowNode({ data, selected }: NodeProps) {
  const { node: n, sentence, incomplete, stats } = data as FlowNodeData;
  const Icon = iconFor(n);
  if (n.kind === "sticky") {
    // Nota del lienzo: sin puertos, solo para explicar.
    return (
      <div className={cn("zs-node-in rounded-[14px] px-3.5 py-3 text-[12.5px] leading-relaxed text-slate-700 shadow-[0_8px_20px_-16px_rgba(13,27,42,.5)]", STICKY_BG[n.color], selected && "ring-2 ring-slate-500/40")} style={{ width: 220 }}>
        <p className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          <Icon className="h-3.5 w-3.5" /> Nota
        </p>
        <p className="whitespace-pre-wrap">{n.text || "Escribe una nota…"}</p>
      </div>
    );
  }
  const ports = PORTS_OF[n.kind];
  const isTrigger = n.kind === "trigger";
  const isLogic = n.kind === "condition" || n.kind === "split" || n.kind === "wait_until" || (n.kind === "step" && n.step.type === "wait");
  return (
    <div
      className={cn(
        "zs-node-in relative rounded-[18px] border bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(13,27,42,.05),0_10px_24px_-18px_rgba(13,27,42,.4)] transition-[box-shadow,border-color] duration-200",
        isTrigger ? "border-accent/50" : "border-slate-200",
        selected && "border-accent shadow-[0_0_0_3px_rgb(var(--rd-accent)/0.22),0_14px_30px_-18px_rgba(13,27,42,.45)]",
      )}
      style={{ width: NODE_WIDTH }}
    >
      {!isTrigger ? <Handle type="target" position={Position.Top} className={handleClass} /> : null}
      <div className="flex items-center gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-[12px]", isTrigger ? "bg-accent text-white" : isLogic ? "bg-slate-100 text-slate-600" : "bg-accent-mist text-accent-strong")}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={isTrigger ? 2.2 : 1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">{isTrigger ? "Cuando" : n.kind === "condition" ? "Si" : n.kind === "split" ? "Dividir" : n.kind === "wait_until" ? "Esperar" : "Luego"}</p>
          <p className="truncate text-[14px] font-semibold leading-tight text-slate-900">{nodeTitle(n)}</p>
          <p className="truncate text-[12px] text-slate-500" title={sentence}>
            {sentence}
          </p>
        </div>
        {incomplete ? <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" aria-label="Falta completar" /> : null}
      </div>

      {stats ? (
        <div className="zs-in mt-2.5 flex gap-1.5 border-t border-slate-100 pt-2 text-[11px] font-semibold tabular-nums">
          <span className="rounded-full bg-success-soft px-2 py-0.5 text-success">{stats.passed} pasaron</span>
          {stats.waiting ? <span className="rounded-full bg-accent-mist px-2 py-0.5 text-accent-strong">{stats.waiting} esperan</span> : null}
          {stats.failed ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">{stats.failed} error</span> : null}
        </div>
      ) : null}

      {ports.map((p, i) => {
        const left = ports.length === 1 ? 50 : i === 0 ? 28 : 72;
        return (
          <span key={p}>
            <Handle type="source" id={p} position={Position.Bottom} className={handleClass} style={{ left: `${left}%` }} />
            {PORT_LABEL[p] ? (
              <span
                className={cn("pointer-events-none absolute -bottom-[22px] -translate-x-1/2 rounded-full px-1.5 text-[10.5px] font-bold", p === "yes" ? "text-success" : p === "no" ? "text-slate-500" : "text-accent-strong")}
                style={{ left: `${left}%` }}
              >
                {PORT_LABEL[p]}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
});

export function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, data }: EdgeProps) {
  const d = data as FlowEdgeData | undefined;
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 14, offset: 22 });
  const { setEdges } = useReactFlow();
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: selected ? "rgb(var(--rd-accent-strong))" : "rgb(148 163 184)", strokeWidth: selected ? 2.2 : 1.6 }} />
      {d?.active ? (
        <circle r="3.2" className="fill-[rgb(var(--rd-accent))]" aria-hidden="true">
          <animateMotion dur="2.4s" repeatCount="indefinite" path={path} />
        </circle>
      ) : null}
      <EdgeLabelRenderer>
        <button
          type="button"
          aria-label="Quitar conexión"
          onClick={() => (d?.onDelete ? d.onDelete(id) : setEdges((es) => es.filter((e) => e.id !== id)))}
          className={cn(
            "nodrag nopan pointer-events-auto absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-slate-200 bg-white text-slate-400 shadow-sm transition-opacity hover:border-red-300 hover:text-red-600",
            selected ? "opacity-100" : "opacity-0 hover:opacity-100",
          )}
          style={{ left: labelX, top: labelY }}
        >
          <X className="h-3 w-3" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

export const nodeTypes = { flow: FlowNode };
export const edgeTypes = { flow: FlowEdge };
