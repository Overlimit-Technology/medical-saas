"use client";

/**
 * Editor de flujos a pantalla completa, tipo n8n (D-177), con el diseño de Zensya.
 * Lienzo con puntos, nodos que se arrastran, conexiones desde los puertos (Sí/No, A/B), acciones que
 * se agregan con clic o arrastrándolas desde el panel derecho, zoom, minimapa, deshacer/rehacer,
 * «Ordenar», cifras por nodo y el interruptor Borrador · Activo. Los borradores se guardan solos.
 */
import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { ArrowLeft, BarChart3, Check, Loader2, Redo2, Undo2, Wand2 } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import {
  checkGraph,
  CONDITION_NEEDS_VALUE,
  defaultStep,
  PORTS_OF,
  stepSchema,
  structureProblem,
  triggerSchema,
  type FlowGraph,
  type FlowStatus,
  type FlowTrigger,
  type GraphEdge,
  type GraphNode,
  type Port,
} from "@/lib/crm/flows";
import type { FlowDto } from "@/server/crm/flows/FlowsService";
import { Switch } from "../../ui";
import { nodeSentence, type Refs } from "../meta";
import Inspector, { DRAG_MIME, type CatalogItem } from "./Inspector";
import { tidy } from "./layout";
import { edgeTypes, NODE_WIDTH, nodeTypes, type FlowEdgeData, type FlowNodeData, type NodeStats } from "./nodes";

const STATUS_LABEL: Record<FlowStatus, string> = { draft: "Sin terminar", active: "Funcionando", paused: "En pausa" };
const STATUS_TONE: Record<FlowStatus, string> = { draft: "bg-slate-100 text-slate-600", active: "bg-success-soft text-success", paused: "bg-amber-50 text-amber-700" };
const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function incomplete(n: GraphNode, trigger: FlowTrigger) {
  if (n.kind === "trigger") return !triggerSchema.safeParse(trigger).success;
  if (n.kind === "step") return !stepSchema.safeParse(n.step).success;
  if (n.kind === "condition" || n.kind === "wait_until") return CONDITION_NEEDS_VALUE[n.cond.field] && !n.cond.value;
  return false;
}

export default function FlowEditor(props: { flow: FlowDto; refs: Refs; emailEnabled: boolean }) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

type Snapshot = { graph: FlowGraph; trigger: FlowTrigger };
type SaveState = "saved" | "dirty" | "saving" | "error";

function Editor({ flow, refs, emailEnabled }: { flow: FlowDto; refs: Refs; emailEnabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const rf = useReactFlow();
  const [graph, setGraph] = useState<FlowGraph>(flow.graph);
  const [trigger, setTrigger] = useState<FlowTrigger>(flow.trigger);
  const [name, setName] = useState(flow.name);
  const [allowReentry, setAllowReentry] = useState(flow.allowReentry);
  const [status, setStatus] = useState<FlowStatus>(flow.status);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  // El último nodo elegido: al volver al catálogo, la acción nueva se agrega bajo él.
  const lastSelected = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId) lastSelected.current = selectedId;
  }, [selectedId]);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState("");
  const [stats, setStats] = useState<Record<string, NodeStats> | null>(null);
  const [busy, setBusy] = useState(false);
  // Tamaño medido de cada nodo (React Flow lo informa por onNodesChange y lo necesita para dibujar las conexiones).
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  const [, bump] = useState(0);
  const active = status === "active";

  // ─── Cambios con deshacer ────────────────────────────────────────────────
  /** Aplica un cambio. Los cambios seguidos del mismo campo (escribir) se juntan en un solo paso de deshacer. */
  const commit = useCallback(
    (next: Partial<Snapshot>, key?: string) => {
      const now = Date.now();
      const coalesce = key && lastKey.current?.key === key && now - lastKey.current.at < 900;
      if (!coalesce) {
        past.current = [...past.current.slice(-49), { graph, trigger }];
        future.current = [];
      }
      lastKey.current = key ? { key, at: now } : null;
      if (next.graph) setGraph(next.graph);
      if (next.trigger) setTrigger(next.trigger);
      setSave("dirty");
      bump((x) => x + 1);
    },
    [graph, trigger],
  );
  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push({ graph, trigger });
    setGraph(prev.graph);
    setTrigger(prev.trigger);
    setSave("dirty");
    bump((x) => x + 1);
  }, [graph, trigger]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push({ graph, trigger });
    setGraph(next.graph);
    setTrigger(next.trigger);
    setSave("dirty");
    bump((x) => x + 1);
  }, [graph, trigger]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // ─── Guardado ────────────────────────────────────────────────────────────
  const persist = useCallback(async () => {
    setSave("saving");
    try {
      const res = await fetch(`/api/crm/flows/${flow.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Automatización sin nombre", trigger, graph, allowReentry }),
      });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !d?.ok) throw new Error(d?.error || "No se pudo guardar.");
      setSave("saved");
      setSaveError("");
      return true;
    } catch (err) {
      setSave("error");
      setSaveError(err instanceof Error ? err.message : "No se pudo guardar.");
      return false;
    }
  }, [flow.id, name, trigger, graph, allowReentry]);

  // Borradores y flujos en pausa se guardan solos; un flujo activo se guarda con el botón (debe quedar completo).
  useEffect(() => {
    if (save !== "dirty" || active) return;
    const t = window.setTimeout(() => void persist(), 1200);
    return () => window.clearTimeout(t);
  }, [save, active, persist]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (save === "dirty" || save === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  async function toggleActive(next: boolean) {
    if (next) {
      const t = triggerSchema.safeParse(trigger);
      const problem = !t.success ? t.error.issues[0]?.message ?? "Revisa cuándo empieza." : checkGraph(graph);
      if (problem) {
        toast({ tone: "error", message: problem });
        return;
      }
    }
    setBusy(true);
    try {
      if (save !== "saved" && !(await persist())) throw new Error(saveError || "Guarda los cambios antes de activar.");
      const res = await fetch(`/api/crm/flows/${flow.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status", status: next ? "active" : "paused" }) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !d?.ok) throw new Error(d?.error || "No se pudo cambiar el estado.");
      setStatus(next ? "active" : "paused");
      toast({ tone: "success", message: next ? "Lista: desde ahora funciona sola." : "En pausa. Quienes iban a medio camino siguen cuando la vuelvas a activar." });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo cambiar el estado." });
    } finally {
      setBusy(false);
    }
  }

  async function deleteFlow() {
    if (!(await confirm({ title: `¿Eliminar «${name}»?`, message: "También se borra su historial. Las tareas que ya creó se mantienen.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    const res = await fetch(`/api/crm/flows/${flow.id}`, { method: "DELETE" });
    if (!res.ok) return toast({ tone: "error", message: "No se pudo eliminar." });
    setSave("saved");
    toast({ tone: "success", message: "Automatización eliminada." });
    router.push("/crm/automatizaciones");
    router.refresh();
  }

  async function toggleStats() {
    if (stats) return setStats(null);
    const res = await fetch(`/api/crm/flows/${flow.id}/stats`, { cache: "no-store" });
    const d = (await res.json().catch(() => null)) as { ok?: boolean; item?: Record<string, NodeStats>; items?: Record<string, NodeStats> } | null;
    if (!res.ok || !d?.ok) return toast({ tone: "error", message: "No se pudieron cargar las cifras." });
    setStats((d.items ?? d.item ?? {}) as Record<string, NodeStats>);
  }

  // ─── Grafo → React Flow ──────────────────────────────────────────────────
  const deleteEdge = useCallback((id: string) => commit({ graph: { ...graph, edges: graph.edges.filter((e) => e.id !== id) } }), [graph, commit]);

  const nodes: Node[] = useMemo(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "flow",
        position: { x: n.x, y: n.y },
        measured: measured[n.id],
        selected: n.id === selectedId,
        deletable: n.kind !== "trigger",
        data: {
          node: n,
          sentence: nodeSentence(n, trigger, refs),
          incomplete: incomplete(n, trigger),
          stats: stats ? stats[n.id] ?? { passed: 0, failed: 0, waiting: 0 } : null,
          active,
        } satisfies FlowNodeData,
      })),
    [graph.nodes, selectedId, trigger, refs, stats, active, measured],
  );
  const edges: Edge[] = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.port,
        type: "flow",
        selected: e.id === selectedEdge,
        data: { port: e.port, active, onDelete: deleteEdge } satisfies FlowEdgeData,
      })),
    [graph.edges, selectedEdge, active, deleteEdge],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      let g = graph;
      let moved = false;
      let removed = false;
      for (const c of changes) {
        if (c.type === "dimensions" && c.dimensions) {
          const dims = c.dimensions;
          setMeasured((m) => (m[c.id]?.width === dims.width && m[c.id]?.height === dims.height ? m : { ...m, [c.id]: dims }));
        } else if (c.type === "position" && c.position) {
          g = { ...g, nodes: g.nodes.map((n) => (n.id === c.id ? { ...n, x: Math.round(c.position!.x), y: Math.round(c.position!.y) } : n)) };
          moved = true;
        } else if (c.type === "select") {
          if (c.selected) setSelectedId(c.id);
          else setSelectedId((cur) => (cur === c.id ? null : cur));
        } else if (c.type === "remove") {
          const target = g.nodes.find((n) => n.id === c.id);
          if (!target || target.kind === "trigger") continue;
          g = { nodes: g.nodes.filter((n) => n.id !== c.id), edges: g.edges.filter((e) => e.source !== c.id && e.target !== c.id) };
          removed = true;
          setSelectedId(null);
        }
      }
      if (removed) commit({ graph: g });
      else if (moved) commit({ graph: g }, "drag");
    },
    [graph, commit],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      let g = graph;
      let removed = false;
      for (const c of changes) {
        if (c.type === "select") setSelectedEdge(c.selected ? c.id : null);
        if (c.type === "remove") {
          g = { ...g, edges: g.edges.filter((e) => e.id !== c.id) };
          removed = true;
        }
      }
      if (removed) commit({ graph: g });
    },
    [graph, commit],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      const port = (c.sourceHandle ?? "next") as Port;
      // Cada salida va a un solo paso: conectar de nuevo reemplaza la conexión anterior.
      const edgesNext: GraphEdge[] = [...graph.edges.filter((e) => !(e.source === c.source && e.port === port)), { id: newId("e"), source: c.source, target: c.target, port }];
      const candidate = { ...graph, edges: edgesNext };
      const problem = structureProblem(candidate);
      if (problem) return toast({ tone: "error", message: problem });
      commit({ graph: candidate });
    },
    [graph, commit, toast],
  );

  // ─── Agregar nodos ───────────────────────────────────────────────────────
  const makeNode = (it: CatalogItem, x: number, y: number): GraphNode => {
    const id = newId("n");
    if (it.kind === "condition") return { id, kind: "condition", x, y, cond: { field: "tag", op: "is", value: "" } };
    if (it.kind === "split") return { id, kind: "split", x, y, percentA: 50 };
    if (it.kind === "wait_until") return { id, kind: "wait_until", x, y, cond: { field: "replied", op: "is", value: "" }, days: 3 };
    if (it.kind === "sticky") return { id, kind: "sticky", x: x + 300, y: y - 170, text: "", color: "amber" };
    return { id, kind: "step", x, y, step: defaultStep(it.type) };
  };

  /** Clic en el catálogo: el paso queda bajo el nodo elegido (o el último) y se conecta a su salida libre. */
  const addFromCatalog = (it: CatalogItem) => {
    const anchor = graph.nodes.find((n) => n.id === (selectedId ?? lastSelected.current)) ?? [...graph.nodes].sort((a, b) => b.y - a.y)[0];
    const freePort = anchor ? PORTS_OF[anchor.kind].find((p) => !graph.edges.some((e) => e.source === anchor.id && e.port === p)) : undefined;
    const offsetX = anchor && anchor.kind !== "step" && anchor.kind !== "trigger" ? (freePort === PORTS_OF[anchor.kind][0] ? -170 : 170) : 0;
    const node = makeNode(it, (anchor?.x ?? 0) + offsetX, (anchor?.y ?? 0) + 170);
    const edgesNext = anchor && freePort ? [...graph.edges, { id: newId("e"), source: anchor.id, target: node.id, port: freePort }] : graph.edges;
    commit({ graph: { nodes: [...graph.nodes, node], edges: edgesNext } });
    setSelectedId(node.id);
    window.setTimeout(() => rf.setCenter(node.x + NODE_WIDTH / 2, node.y + 40, { zoom: rf.getZoom(), duration: 400 }), 30);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_MIME);
    if (!raw) return;
    const it = JSON.parse(raw) as CatalogItem;
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const node = makeNode(it, Math.round(p.x - NODE_WIDTH / 2), Math.round(p.y - 30));
    commit({ graph: { ...graph, nodes: [...graph.nodes, node] } });
    setSelectedId(node.id);
  };

  const duplicate = (id: string) => {
    const n = graph.nodes.find((x) => x.id === id);
    if (!n || n.kind === "trigger") return;
    const copy = { ...structuredClone(n), id: newId("n"), x: n.x + 40, y: n.y + 40 };
    commit({ graph: { ...graph, nodes: [...graph.nodes, copy] } });
    setSelectedId(copy.id);
  };
  const removeNode = (id: string) => {
    commit({ graph: { nodes: graph.nodes.filter((n) => n.id !== id), edges: graph.edges.filter((e) => e.source !== id && e.target !== id) } });
    setSelectedId(null);
  };
  const doTidy = () => {
    commit({ graph: tidy(graph) });
    window.setTimeout(() => rf.fitView({ padding: 0.25, duration: 500 }), 40);
  };

  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;
  const problems = useMemo(() => {
    const t = triggerSchema.safeParse(trigger);
    return !t.success ? t.error.issues[0]?.message ?? "Revisa cuándo empieza." : checkGraph(graph);
  }, [graph, trigger]);

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#f5f8fa]">
      {/* Barra superior */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white px-3 sm:px-4">
        <Link href="/crm/automatizaciones" className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Automatizaciones
        </Link>
        <span className="h-6 w-px bg-slate-200" />
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setSave("dirty");
          }}
          maxLength={80}
          aria-label="Nombre de la automatización"
          className="min-w-0 max-w-[320px] flex-1 truncate rounded-lg bg-transparent px-2 py-1 font-display text-[16px] font-bold text-slate-900 outline-none transition hover:bg-slate-50 focus:bg-slate-50 focus:ring-2 focus:ring-accent/20"
        />
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>
        <span className="hidden items-center gap-1 text-xs text-slate-500 md:inline-flex" role="status" title={save === "error" ? saveError : undefined}>
          {save === "saving" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Guardando…
            </>
          ) : save === "saved" ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" /> Guardado
            </>
          ) : save === "error" ? (
            <span className="max-w-[260px] truncate text-red-600">No se guardó: {saveError}</span>
          ) : active ? (
            <span className="text-amber-700">Cambios sin guardar</span>
          ) : (
            "Sin guardar"
          )}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={!past.current.length} onClick={undo} className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30">
            <Undo2 className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl+Shift+Z)" disabled={!future.current.length} onClick={redo} className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30">
            <Redo2 className="h-4 w-4" />
          </button>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          {active && save !== "saved" ? (
            <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => void persist()} disabled={save === "saving"}>
              Guardar cambios
            </button>
          ) : null}
          <label className="ml-1 flex items-center gap-2 rounded-xl px-2 text-[13px] font-medium text-slate-600">
            <span className={cn(!active && "text-slate-900")}>Apagada</span>
            <Switch checked={active} disabled={busy} onChange={(v) => void toggleActive(v)} label={active ? "Pausar" : "Activar"} />
            <span className={cn(active && "text-success")}>Funcionando</span>
          </label>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Lienzo */}
        <div className="relative min-w-0 flex-1" onDragOver={(e) => (e.preventDefault(), (e.dataTransfer.dropEffect = "move"))} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onPaneClick={() => (setSelectedId(null), setSelectedEdge(null))}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={1.6}
            proOptions={{ hideAttribution: true }}
            defaultEdgeOptions={{ type: "flow" }}
            connectionLineStyle={{ stroke: "rgb(var(--rd-accent-strong))", strokeWidth: 2 }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="rgb(203 213 225)" />
            <Controls showInteractive={false} position="bottom-left" className="!overflow-hidden !rounded-xl !border !border-slate-200 !shadow-sm [&>button]:!border-slate-100" />
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              nodeColor={(n) => ((n.data as FlowNodeData).node.kind === "trigger" ? "rgb(80 201 213)" : "rgb(203 213 225)")}
              nodeBorderRadius={8}
              maskColor="rgba(245,248,250,.7)"
              className="!rounded-xl !border !border-slate-200 !shadow-sm"
            />
          </ReactFlow>

          {/* Herramientas del lienzo */}
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-slate-200/80 bg-white/95 p-1 shadow-[0_8px_24px_-18px_rgba(13,27,42,.5)] backdrop-blur">
              <button type="button" onClick={doTidy} className="inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                <Wand2 className="h-4 w-4" strokeWidth={1.9} /> Ordenar
              </button>
              <button type="button" aria-pressed={Boolean(stats)} onClick={() => void toggleStats()} className={cn("inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-medium", stats ? "bg-accent-mist text-accent-strong" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}>
                <BarChart3 className="h-4 w-4" strokeWidth={1.9} /> Cifras
              </button>
            </div>
          </div>

          {problems && !active ? (
            <p className="zs-in pointer-events-none absolute bottom-4 left-1/2 max-w-[min(520px,70%)] -translate-x-1/2 truncate rounded-full border border-amber-200 bg-amber-50/95 px-3.5 py-1.5 text-xs text-amber-800 shadow-sm">
              Para activar: {problems}
            </p>
          ) : null}
        </div>

        <Inspector
          graph={graph}
          trigger={trigger}
          selected={selected}
          refs={refs}
          emailEnabled={emailEnabled}
          name={name}
          allowReentry={allowReentry}
          flowId={flow.id}
          onTrigger={(t) => commit({ trigger: t }, "trigger")}
          onNode={(n) => commit({ graph: { ...graph, nodes: graph.nodes.map((x) => (x.id === n.id ? n : x)) } }, `node:${n.id}`)}
          onAdd={addFromCatalog}
          onDuplicate={duplicate}
          onDelete={removeNode}
          onDeselect={() => setSelectedId(null)}
          onName={(v) => (setName(v), setSave("dirty"))}
          onReentry={(v) => (setAllowReentry(v), setSave("dirty"))}
          onDeleteFlow={() => void deleteFlow()}
          onRestore={(v) => {
            commit({ graph: v.graph, trigger: v.trigger });
            setName(v.name);
            toast({ tone: "success", message: "Versión cargada en el lienzo. Guarda para aplicarla." });
            window.setTimeout(() => rf.fitView({ padding: 0.25, duration: 500 }), 40);
          }}
        />
      </div>
    </div>
  );
}
