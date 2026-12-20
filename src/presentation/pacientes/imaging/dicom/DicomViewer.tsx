"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Contrast,
  Download,
  Eraser,
  FlipHorizontal2,
  Hand,
  Keyboard,
  Link2,
  Loader2,
  Maximize,
  Minimize,
  Move,
  Pause,
  Play,
  RotateCw,
  Search,
  Share2,
  Star,
  SunMedium,
  Undo2,
  X,
} from "lucide-react";
import type { Types } from "@cornerstonejs/core";
import { ANNOTATION_TOOLS, imageIdFor, imageRefOf, toCornerstoneAnnotation, volumeSuitability, type AnnotationToolName, type StoredAnnotation } from "@/lib/imaging/viewerAnnotations";

/**
 * PA18 · Visor DICOM con Cornerstone3D, a pantalla completa dentro de la app.
 *
 * - Series a la izquierda; de 1 a 4 visores lado a lado (con sincronización opcional de cortes, ventana/nivel y
 *   zoom) y comparación con estudios anteriores del mismo paciente.
 * - Herramientas: ventana/nivel, mover, zoom, longitud, ángulo, Cobb, elipse, rectángulo y mano alzada (área, promedio,
 *   desviación y mín/máx en HU para TC), sonda HU, flecha con texto, texto, borrar y deshacer. Las mediciones se
 *   guardan por estudio e imagen con su autor y fecha; imágenes clave con su resumen.
 * - Cine con FPS y bucle; MPR axial/coronal/sagital con líneas de referencia para series volumétricas de TC y RM.
 * - Exportar la imagen visible en PNG o JPG (con o sin anotaciones) y el DICOM anonimizado; compartir con el paciente.
 * - En el portal (`mode="portal"`) es solo lectura: cortes, zoom, mover y ventana/nivel.
 *
 * Mouse: izquierdo = herramienta elegida, central = mover, derecho = zoom, rueda = cortes.
 * Tablet: un dedo = herramienta elegida (Mover por defecto en pantallas táctiles), pellizcar = zoom, tres dedos = ventana/nivel.
 */

export type ViewerSeries = { id: string; modality: string | null; description: string | null; seriesNumber: number | null; instances: Array<{ id: string; number: number | null; frames: number }> };
export type ViewerStudy = {
  id: string;
  patientName: string;
  description: string | null;
  studyDate: string | null;
  modalities: string[];
  series: ViewerSeries[];
};

type NavTool = "WindowLevel" | "Pan" | "Zoom";
type Tool = NavTool | AnnotationToolName | "Eraser" | "Crosshairs";
type Saved = StoredAnnotation & { authorName: string; createdAt: string; updatedAt: string; canEdit: boolean };
type KeyImage = { id: string; seriesId: string; instanceId: string; frame: number; note: string | null; authorName: string; createdAt: string };
type Prior = { id: string; description: string | null; studyDate: string | null; modalities: string[] };
type Cell = { studyId: string; seriesId: string };
type CellInfo = { index: number; total: number; ww: number; wc: number; zoom: number; spacing: string };

const PRESETS: Array<{ label: string; ww: number; wc: number }> = [
  { label: "Partes blandas", ww: 400, wc: 40 },
  { label: "Pulmón", ww: 1500, wc: -600 },
  { label: "Hueso", ww: 2000, wc: 300 },
  { label: "Cerebro", ww: 80, wc: 40 },
  { label: "Abdomen", ww: 350, wc: 50 },
];
const FPS = [5, 10, 15, 20, 30];
const ENGINE_ID = "zensya-dicom";
const STACK_GROUP = "zensya-dicom-stack";
const MPR_GROUP = "zensya-dicom-mpr";
const SYNC = { scroll: "zensya-sync-scroll", voi: "zensya-sync-voi", zoom: "zensya-sync-zoom" } as const;
const vpId = (i: number) => `zensya-dicom-vp-${i}`;
const mprId = (i: number) => `zensya-dicom-mpr-${i}`;
const EMPTY_INFO: CellInfo = { index: 0, total: 0, ww: 0, wc: 0, zoom: 1, spacing: "" };

type CsTools = typeof import("@cornerstonejs/tools");
type CsCore = typeof import("@cornerstonejs/core");

const TOOL_CLASS = (t: CsTools) =>
  ({
    WindowLevel: t.WindowLevelTool,
    Pan: t.PanTool,
    Zoom: t.ZoomTool,
    Length: t.LengthTool,
    Angle: t.AngleTool,
    CobbAngle: t.CobbAngleTool,
    EllipticalROI: t.EllipticalROITool,
    RectangleROI: t.RectangleROITool,
    PlanarFreehandROI: t.PlanarFreehandROITool,
    Probe: t.ProbeTool,
    ArrowAnnotate: t.ArrowAnnotateTool,
    Label: t.LabelTool,
    Eraser: t.EraserTool,
    Crosshairs: t.CrosshairsTool,
  }) as const;

/** Texto que piden las herramientas de flecha y texto: lo resuelve una ventanita del propio visor. */
type TextAsk = { title: string; initial: string; resolve: (v: string | null) => void };
const textAsker: { current: ((title: string, initial: string) => Promise<string | null>) | null } = { current: null };

let csReady: Promise<{ core: CsCore; tools: CsTools }> | null = null;

/** Inicia Cornerstone una sola vez por pestaña (WASM y workers se sirven desde el propio dominio). */
function ensureCornerstone() {
  if (!csReady) {
    csReady = (async () => {
      const core = await import("@cornerstonejs/core");
      const loader = await import("@cornerstonejs/dicom-image-loader");
      const tools = await import("@cornerstonejs/tools");
      await core.init();
      loader.init({ maxWebWorkers: Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))) });
      tools.init();
      for (const T of [...Object.values(TOOL_CLASS(tools)), tools.StackScrollTool] as Array<Parameters<CsTools["addTool"]>[0]>) {
        try {
          tools.addTool(T);
        } catch {
          /* ya agregada */
        }
      }
      const ask = (done: (text: string) => void, title: string, initial = "") => {
        void (textAsker.current?.(title, initial) ?? Promise.resolve(null)).then((t) => done(t ?? ""));
      };
      (tools as unknown as { __zsAsk?: typeof ask }).__zsAsk = ask;
      return { core, tools };
    })();
  }
  return csReady;
}

const textConfig = (tools: CsTools) => {
  const ask = (tools as unknown as { __zsAsk: (done: (t: string) => void, title: string, initial?: string) => void }).__zsAsk;
  return {
    getTextCallback: (done: (t: string) => void) => ask(done, "Texto de la anotación"),
    changeTextCallback: (data: { data?: { text?: string; label?: string } }, _evt: unknown, done: (t: string) => void) => ask(done, "Cambiar el texto", data?.data?.text ?? data?.data?.label ?? ""),
  };
};

const isTouch = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
const dateCl = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CL", { timeZone: "UTC" }) : "");
const dateTimeCl = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

export default function DicomViewer({ study, onClose, mode = "clinic", portalSlug }: { study: ViewerStudy; onClose: () => void; mode?: "clinic" | "portal"; portalSlug?: string }) {
  const portal = mode === "portal";
  const root = useRef<HTMLDivElement>(null);
  const cellEls = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);
  const mprEls = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const cs = useRef<{ core: CsCore; tools: CsTools } | null>(null);
  const loaded = useRef<string[]>(["", "", "", ""]);
  const savedRef = useRef<Map<string, Saved>>(new Map());
  const restoring = useRef<Set<string>>(new Set());
  const undoStack = useRef<Array<{ type: "add" | "remove"; annotation: Record<string, unknown> }>>([]);
  const undoing = useRef(false);
  const saveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [ready, setReady] = useState<"loading" | "ready" | "error">("loading");
  const [studies, setStudies] = useState<ViewerStudy[]>([study]);
  const [layout, setLayout] = useState(1);
  const [cells, setCells] = useState<Cell[]>(() => Array.from({ length: 4 }, () => ({ studyId: study.id, seriesId: study.series[0]?.id ?? "" })));
  const [active, setActive] = useState(0);
  const [tool, setTool] = useState<Tool>(() => (isTouch() ? "Pan" : "WindowLevel"));
  const [infos, setInfos] = useState<CellInfo[]>([EMPTY_INFO, EMPTY_INFO, EMPTY_INFO, EMPTY_INFO]);
  const [cellError, setCellError] = useState<boolean[]>([false, false, false, false]);
  const [sync, setSync] = useState({ scroll: false, voi: false, zoom: false });
  const [cine, setCine] = useState({ playing: false, fps: 10, loop: true });
  const [mpr, setMpr] = useState<{ studyId: string; seriesId: string } | null>(null);
  const [mprState, setMprState] = useState<{ status: "idle" | "loading" | "ready" | "error"; done: number; total: number; message: string }>({ status: "idle", done: 0, total: 0, message: "" });
  const [saved, setSaved] = useState<Saved[]>([]);
  const [keyImages, setKeyImages] = useState<KeyImage[]>([]);
  const [priors, setPriors] = useState<Prior[] | null>(null);
  const [share, setShare] = useState<{ sharedAt: string | null; sharedBy: string | null } | null>(null);
  const [panel, setPanel] = useState<"series" | "measures" | "keys">("series");
  const [menu, setMenu] = useState<null | "tools" | "export" | "compare" | "share">(null);
  const [privacy, setPrivacy] = useState(false);
  const [help, setHelp] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [ask, setAsk] = useState<TextAsk | null>(null);
  const [askValue, setAskValue] = useState("");

  const fileBase = useMemo(() => {
    if (typeof window === "undefined") return "";
    return portal ? `${location.origin}/api/portal/${portalSlug}/imagenes/instancias/{id}` : `${location.origin}/api/imaging/dicom/instances/{id}/file`;
  }, [portal, portalSlug]);

  const seriesOf = useCallback((c: Cell) => studies.find((s) => s.id === c.studyId)?.series.find((x) => x.id === c.seriesId) ?? null, [studies]);
  const idsOf = useCallback((s: ViewerSeries) => s.instances.flatMap((i) => Array.from({ length: Math.max(1, i.frames) }, (_, f) => imageIdFor(fileBase, { instanceId: i.id, frame: f }, i.frames))), [fileBase]);
  /** Instancia → estudio y serie, para guardar cada medición en su estudio (también en los anteriores). */
  const instanceIndex = useMemo(() => {
    const m = new Map<string, { studyId: string; seriesId: string; frames: number }>();
    for (const st of studies) for (const se of st.series) for (const i of se.instances) m.set(i.id, { studyId: st.id, seriesId: se.id, frames: i.frames });
    return m;
  }, [studies]);
  const indexRef = useRef(instanceIndex);
  indexRef.current = instanceIndex;

  const flash = useCallback((tone: "ok" | "error", text: string) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 4000);
  }, []);

  // Ventanita de texto para flecha y texto.
  useEffect(() => {
    textAsker.current = (title, initial) =>
      new Promise((resolve) => {
        setAskValue(initial);
        setAsk({ title, initial, resolve });
      });
    return () => {
      textAsker.current = null;
    };
  }, []);

  const api = useCallback(async <T,>(url: string, init?: { method?: string; json?: unknown }): Promise<T | null> => {
    try {
      const res = await fetch(url, {
        method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
        headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
        cache: "no-store",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        flash("error", body?.error ?? "No se pudo completar. Prueba de nuevo.");
        return null;
      }
      return body as T;
    } catch {
      flash("error", "Sin conexión. Revisa tu internet.");
      return null;
    }
  }, [flash]);

  const viewport = useCallback((i: number) => {
    const engine = cs.current?.core.getRenderingEngine(ENGINE_ID);
    return (engine?.getViewport(vpId(i)) as Types.IStackViewport | undefined) ?? null;
  }, []);

  const refreshInfo = useCallback((i: number) => {
    const vp = viewport(i);
    const core = cs.current?.core;
    if (!vp || !core) return;
    const ids = vp.getImageIds();
    const idx = vp.getCurrentImageIdIndex();
    const { voiRange } = vp.getProperties();
    const plane = core.metaData.get("imagePlaneModule", ids[idx]) as { rowPixelSpacing?: number; usingDefaultValues?: boolean } | undefined;
    const info: CellInfo = {
      index: idx,
      total: ids.length,
      ww: voiRange ? Math.round(voiRange.upper - voiRange.lower) : 0,
      wc: voiRange ? Math.round((voiRange.upper + voiRange.lower) / 2) : 0,
      zoom: typeof vp.getZoom === "function" ? vp.getZoom() : 1,
      spacing: !plane || plane.usingDefaultValues || !plane.rowPixelSpacing ? "Sin calibración: se mide en píxeles" : "",
    };
    setInfos((prev) => prev.map((p, n) => (n === i ? info : p)));
  }, [viewport]);

  // ── Motor ──────────────────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let disposed = false;
    const els = cellEls.current;
    (async () => {
      try {
        const lib = await ensureCornerstone();
        if (disposed) return;
        cs.current = lib;
        lib.core.getRenderingEngine(ENGINE_ID)?.destroy();
        new lib.core.RenderingEngine(ENGINE_ID);
        setReady("ready");
      } catch (e) {
        console.error("[dicom] no se pudo iniciar el visor", e);
        if (!disposed) setReady("error");
      }
    })();
    return () => {
      disposed = true;
      const lib = cs.current;
      if (!lib) return;
      for (const id of Object.values(SYNC)) lib.tools.SynchronizerManager.destroySynchronizer(id);
      lib.tools.ToolGroupManager.destroyToolGroup(STACK_GROUP);
      lib.tools.ToolGroupManager.destroyToolGroup(MPR_GROUP);
      for (const el of els) if (el) lib.tools.utilities.cine.stopClip(el);
      lib.core.getRenderingEngine(ENGINE_ID)?.destroy();
      cs.current = null;
    };
  }, []);

  /** Herramientas de un grupo: el botón izquierdo (y un dedo) para la elegida; central, derecho, rueda y gestos fijos. */
  const bindTools = useCallback((groupId: string, chosen: Tool) => {
    const lib = cs.current;
    if (!lib) return;
    const { tools } = lib;
    const group = tools.ToolGroupManager.getToolGroup(groupId);
    if (!group) return;
    const B = tools.Enums.MouseBindings;
    const names = TOOL_CLASS(tools);
    for (const [key, T] of Object.entries(names)) {
      if (!group.hasTool(T.toolName)) continue;
      if (key === "Pan" || key === "Zoom" || key === "WindowLevel") continue;
      group.setToolPassive(T.toolName, { removeAllBindings: true });
    }
    const primary = [{ mouseButton: B.Primary }, { numTouchPoints: 1 }];
    const set = (t: NavTool, extra: Array<Record<string, unknown>>) => group.setToolActive(names[t].toolName, { bindings: [...(chosen === t ? primary : []), ...extra] as never });
    set("Pan", [{ mouseButton: B.Auxiliary }]);
    set("Zoom", [{ mouseButton: B.Secondary }, { numTouchPoints: 2 }]);
    set("WindowLevel", [{ numTouchPoints: 3 }]);
    if (chosen !== "Pan" && chosen !== "Zoom" && chosen !== "WindowLevel" && group.hasTool(names[chosen].toolName)) group.setToolActive(names[chosen].toolName, { bindings: primary as never });
    if (group.hasTool(tools.StackScrollTool.toolName)) group.setToolActive(tools.StackScrollTool.toolName, { bindings: [{ mouseButton: B.Wheel }] });
  }, []);

  // ── Visores en pila (1 a 4) ────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || mpr) return;
    const { core, tools } = lib;
    const engine = core.getRenderingEngine(ENGINE_ID)!;
    const listeners: Array<() => void> = [];
    const els = cellEls.current;
    for (let i = 0; i < 4; i++) {
      try {
        engine.disableElement(vpId(i));
      } catch {
        /* no estaba */
      }
    }
    loaded.current = ["", "", "", ""];
    tools.ToolGroupManager.destroyToolGroup(STACK_GROUP);
    const group = tools.ToolGroupManager.createToolGroup(STACK_GROUP)!;
    for (const [key, T] of Object.entries(TOOL_CLASS(tools))) {
      if (key === "Crosshairs") continue;
      if (portal && !["WindowLevel", "Pan", "Zoom"].includes(key)) continue;
      group.addTool(T.toolName, key === "ArrowAnnotate" || key === "Label" ? textConfig(tools) : undefined);
    }
    group.addTool(tools.StackScrollTool.toolName);
    for (let i = 0; i < layout; i++) {
      const el = cellEls.current[i];
      if (!el) continue;
      el.oncontextmenu = (e) => e.preventDefault();
      engine.enableElement({ viewportId: vpId(i), type: core.Enums.ViewportType.STACK, element: el, defaultOptions: { background: [0, 0, 0] } });
      group.addViewport(vpId(i), ENGINE_ID);
      const update = () => refreshInfo(i);
      for (const ev of [core.Enums.Events.STACK_NEW_IMAGE, core.Enums.Events.VOI_MODIFIED, core.Enums.Events.CAMERA_MODIFIED]) {
        el.addEventListener(ev, update);
        listeners.push(() => el.removeEventListener(ev, update));
      }
      const focus = () => setActive(i);
      el.addEventListener("pointerdown", focus);
      listeners.push(() => el.removeEventListener("pointerdown", focus));
    }
    bindTools(STACK_GROUP, tool === "Crosshairs" ? "WindowLevel" : tool);
    setCells((c) => [...c]); // vuelve a cargar las series en los visores nuevos
    return () => {
      for (const off of listeners) off();
      for (const el of els) if (el) tools.utilities.cine.stopClip(el);
      setCine((c) => ({ ...c, playing: false }));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la herramienta se cambia aparte sin rehacer los visores
  }, [ready, layout, mpr, portal, refreshInfo, bindTools]);

  // Serie de cada visor.
  useEffect(() => {
    if (ready !== "ready" || mpr) return;
    for (let i = 0; i < layout; i++) {
      const vp = viewport(i);
      const s = seriesOf(cells[i]);
      const key = s ? `${cells[i].studyId}:${s.id}` : "";
      if (!vp || !s || loaded.current[i] === key) continue;
      loaded.current[i] = key;
      const ids = idsOf(s);
      setCellError((e) => e.map((x, n) => (n === i ? false : x)));
      vp.setStack(ids, Math.floor(ids.length / 2))
        .then(() => {
          vp.render();
          refreshInfo(i);
        })
        .catch((e) => {
          console.error("[dicom] serie", e);
          setCellError((x) => x.map((v, n) => (n === i ? true : v)));
        });
    }
  }, [cells, layout, ready, mpr, seriesOf, idsOf, viewport, refreshInfo]);

  // Sincronización entre visores.
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || mpr) return;
    const { tools } = lib;
    for (const id of Object.values(SYNC)) tools.SynchronizerManager.destroySynchronizer(id);
    if (layout < 2) return;
    const made = [
      sync.scroll ? tools.synchronizers.createImageSliceSynchronizer(SYNC.scroll) : null,
      sync.voi ? tools.synchronizers.createVOISynchronizer(SYNC.voi, { syncInvertState: false, syncColormap: false }) : null,
      sync.zoom ? tools.synchronizers.createZoomPanSynchronizer(SYNC.zoom) : null,
    ].filter(Boolean);
    for (const s of made) for (let i = 0; i < layout; i++) s!.add({ renderingEngineId: ENGINE_ID, viewportId: vpId(i) });
    return () => {
      for (const id of Object.values(SYNC)) tools.SynchronizerManager.destroySynchronizer(id);
    };
  }, [sync, layout, ready, mpr]);

  // Herramienta elegida.
  useEffect(() => {
    if (ready !== "ready") return;
    bindTools(mpr ? MPR_GROUP : STACK_GROUP, tool);
  }, [tool, ready, mpr, bindTools]);

  // ── Mediciones guardadas ───────────────────────────────────────────────────────────────────────────────────────
  const restoreAnnotations = useCallback((items: Saved[]) => {
    const lib = cs.current;
    if (!lib) return;
    for (const a of items) {
      const info = indexRef.current.get(a.ref.instanceId);
      if (!info) continue;
      if (lib.tools.annotation.state.getAnnotation(a.uid)) continue;
      const cso = toCornerstoneAnnotation(a, imageIdFor(fileBase, a.ref, info.frames));
      const obj = { ...cso, isLocked: !a.canEdit } as unknown as Parameters<CsTools["annotation"]["state"]["addAnnotation"]>[0];
      restoring.current.add(a.uid);
      lib.tools.annotation.state.addAnnotation(obj, (a.metadata.FrameOfReferenceUID ?? cellEls.current[0]) as never);
      setTimeout(() => restoring.current.delete(a.uid), 0);
    }
    cs.current?.core.getRenderingEngine(ENGINE_ID)?.render();
  }, [fileBase]);

  const loadStudyExtras = useCallback(async (studyId: string) => {
    if (portal) return;
    const [ann, keys] = await Promise.all([
      api<{ items: Saved[] }>(`/api/imaging/dicom/studies/${studyId}/annotations`),
      studyId === study.id ? api<{ items: KeyImage[] }>(`/api/imaging/dicom/studies/${studyId}/key-images`) : Promise.resolve(null),
    ]);
    if (ann) {
      for (const a of ann.items) savedRef.current.set(a.uid, a);
      setSaved(Array.from(savedRef.current.values()));
      restoreAnnotations(ann.items);
    }
    if (keys) setKeyImages(keys.items);
  }, [api, portal, restoreAnnotations, study.id]);

  useEffect(() => {
    if (ready !== "ready" || portal) return;
    void loadStudyExtras(study.id);
    void api<{ sharedAt: string | null; sharedBy: string | null }>(`/api/imaging/dicom/studies/${study.id}/share`).then((r) => r && setShare({ sharedAt: r.sharedAt, sharedBy: r.sharedBy }));
  }, [ready, portal, study.id, loadStudyExtras, api]);

  const persist = useCallback(
    (annotation: Record<string, unknown>) => {
      const meta = (annotation.metadata ?? {}) as { toolName?: string; referencedImageId?: string };
      if (!meta.toolName || !(meta.toolName in ANNOTATION_TOOLS)) return;
      const ref = imageRefOf(meta.referencedImageId);
      const where = ref ? indexRef.current.get(ref.instanceId) : null;
      if (!where) return;
      const uid = String(annotation.annotationUID);
      const timers = saveTimers.current;
      clearTimeout(timers.get(uid));
      timers.set(
        uid,
        setTimeout(async () => {
          timers.delete(uid);
          const r = await api<{ item: { createdAt: string; updatedAt: string } }>(`/api/imaging/dicom/studies/${where.studyId}/annotations`, { method: "PUT", json: { seriesId: where.seriesId, annotation } });
          if (!r) return;
          const prev = savedRef.current.get(uid);
          savedRef.current.set(uid, {
            ...(prev ?? ({} as Saved)),
            uid,
            toolName: meta.toolName as AnnotationToolName,
            seriesId: where.seriesId,
            ref: ref!,
            metadata: prev?.metadata ?? {},
            data: prev?.data ?? { handles: {} },
            authorName: prev?.authorName ?? "Tú",
            createdAt: r.item.createdAt,
            updatedAt: r.item.updatedAt,
            canEdit: true,
          });
          setSaved(Array.from(savedRef.current.values()));
        }, 700),
      );
    },
    [api],
  );

  const forget = useCallback(
    async (annotation: Record<string, unknown>) => {
      const uid = String(annotation.annotationUID);
      clearTimeout(saveTimers.current.get(uid));
      const meta = (annotation.metadata ?? {}) as { referencedImageId?: string };
      const ref = imageRefOf(meta.referencedImageId);
      const where = ref ? indexRef.current.get(ref.instanceId) : null;
      if (!where || !savedRef.current.has(uid)) return;
      const r = await api(`/api/imaging/dicom/studies/${where.studyId}/annotations?uid=${encodeURIComponent(uid)}`, { method: "DELETE" });
      if (r) {
        savedRef.current.delete(uid);
        setSaved(Array.from(savedRef.current.values()));
      }
    },
    [api],
  );

  // Eventos de Cornerstone: guardar, actualizar y borrar; pila para deshacer.
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || portal) return;
    const { core, tools } = lib;
    const E = tools.Enums.Events;
    const C = tools.Enums.ChangeTypes;
    const clone = (a: unknown) => JSON.parse(JSON.stringify(a)) as Record<string, unknown>;
    const onCompleted = (evt: Event) => {
      const a = (evt as CustomEvent).detail?.annotation;
      if (!a || restoring.current.has(a.annotationUID)) return;
      if (!undoing.current) undoStack.current.push({ type: "add", annotation: clone(a) });
      persist(a);
    };
    const onModified = (evt: Event) => {
      const { annotation: a, changeType } = (evt as CustomEvent).detail ?? {};
      if (!a || restoring.current.has(a.annotationUID) || changeType === C.StatsUpdated || changeType === C.InitialSetup) return;
      if (!savedRef.current.has(a.annotationUID) && changeType !== C.LabelChange) return;
      persist(a);
    };
    const onRemoved = (evt: Event) => {
      const a = (evt as CustomEvent).detail?.annotation;
      if (!a) return;
      if (!undoing.current) undoStack.current.push({ type: "remove", annotation: clone(a) });
      void forget(a);
    };
    core.eventTarget.addEventListener(E.ANNOTATION_COMPLETED, onCompleted);
    core.eventTarget.addEventListener(E.ANNOTATION_MODIFIED, onModified);
    core.eventTarget.addEventListener(E.ANNOTATION_REMOVED, onRemoved);
    return () => {
      core.eventTarget.removeEventListener(E.ANNOTATION_COMPLETED, onCompleted);
      core.eventTarget.removeEventListener(E.ANNOTATION_MODIFIED, onModified);
      core.eventTarget.removeEventListener(E.ANNOTATION_REMOVED, onRemoved);
    };
  }, [ready, portal, persist, forget]);

  const undo = useCallback(() => {
    const lib = cs.current;
    const last = undoStack.current.pop();
    if (!lib || !last) return;
    const uid = String(last.annotation.annotationUID);
    const saved = savedRef.current.get(uid);
    if (saved && !saved.canEdit) return flash("error", "Esa medición es de otra persona.");
    undoing.current = true;
    try {
      if (last.type === "add") {
        lib.tools.annotation.state.removeAnnotation(uid);
      } else {
        const meta = last.annotation.metadata as { FrameOfReferenceUID?: string };
        lib.tools.annotation.state.addAnnotation(last.annotation as never, (meta.FrameOfReferenceUID ?? cellEls.current[active]) as never);
        persist(last.annotation);
      }
    } finally {
      undoing.current = false;
    }
    lib.core.getRenderingEngine(ENGINE_ID)?.render();
  }, [active, flash, persist]);

  // ── Acciones del visor activo ──────────────────────────────────────────────────────────────────────────────────
  const act = useCallback(
    (what: "reset" | "invert" | "rotate" | "flip" | { ww: number; wc: number }) => {
      const vp = viewport(active);
      if (!vp) return;
      if (what === "reset") {
        vp.resetProperties();
        vp.resetCamera();
      } else if (what === "invert") {
        vp.setProperties({ invert: !vp.getProperties().invert });
      } else if (what === "rotate" || what === "flip") {
        const pres = vp.getViewPresentation() as { rotation?: number; flipHorizontal?: boolean };
        vp.setViewPresentation(what === "rotate" ? { ...pres, rotation: ((pres.rotation ?? 0) + 90) % 360 } : ({ ...pres, flipHorizontal: !pres.flipHorizontal } as never));
      } else {
        vp.setProperties({ voiRange: { lower: what.wc - what.ww / 2, upper: what.wc + what.ww / 2 } });
      }
      vp.render();
      refreshInfo(active);
    },
    [active, viewport, refreshInfo],
  );

  const currentRef = useCallback(() => {
    const vp = viewport(active);
    if (!vp) return null;
    const ref = imageRefOf(vp.getImageIds()[vp.getCurrentImageIdIndex()]);
    const where = ref ? instanceIndex.get(ref.instanceId) : null;
    return ref && where ? { ...ref, ...where } : null;
  }, [active, viewport, instanceIndex]);

  const toggleKey = useCallback(async () => {
    const cur = currentRef();
    if (!cur || portal) return;
    if (cur.studyId !== study.id) return flash("error", "Las imágenes clave se marcan en el estudio que abriste.");
    const r = await api<{ marked: boolean }>(`/api/imaging/dicom/studies/${study.id}/key-images`, { json: { seriesId: cur.seriesId, instanceId: cur.instanceId, frame: cur.frame } });
    if (!r) return;
    const list = await api<{ items: KeyImage[] }>(`/api/imaging/dicom/studies/${study.id}/key-images`);
    if (list) setKeyImages(list.items);
    flash("ok", r.marked ? "Imagen marcada como clave." : "Imagen desmarcada.");
  }, [api, currentRef, flash, portal, study.id]);

  /** Lleva el visor activo a una imagen (de una medición o imagen clave). */
  const jumpTo = useCallback(
    async (seriesId: string, instanceId: string, frame: number) => {
      const where = instanceIndex.get(instanceId);
      if (!where) return;
      setCells((c) => c.map((x, n) => (n === active ? { studyId: where.studyId, seriesId } : x)));
      const s = studies.find((st) => st.id === where.studyId)?.series.find((x) => x.id === seriesId);
      if (!s) return;
      const target = imageIdFor(fileBase, { instanceId, frame }, where.frames);
      // Espera a que el visor tenga la serie y salta al corte.
      for (let tries = 0; tries < 40; tries++) {
        const vp = viewport(active);
        const idx = vp?.getImageIds().indexOf(target) ?? -1;
        if (vp && idx >= 0) {
          await vp.setImageIdIndex(idx);
          return;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    [active, fileBase, instanceIndex, studies, viewport],
  );

  // Cine.
  useEffect(() => {
    const lib = cs.current;
    const el = cellEls.current[active];
    if (!lib || !el || ready !== "ready" || mpr) return;
    if (cine.playing) lib.tools.utilities.cine.playClip(el, { framesPerSecond: cine.fps, loop: cine.loop });
    else lib.tools.utilities.cine.stopClip(el);
    return () => {
      lib.tools.utilities.cine.stopClip(el);
    };
  }, [cine, active, ready, mpr]);

  // ── Comparar con estudios anteriores ───────────────────────────────────────────────────────────────────────────
  const openPriors = useCallback(async () => {
    setMenu("compare");
    if (priors) return;
    const r = await api<{ items: Prior[] }>(`/api/imaging/dicom/studies/${study.id}/prior`);
    setPriors(r?.items ?? []);
  }, [api, priors, study.id]);

  const compareWith = useCallback(
    async (p: Prior) => {
      setMenu(null);
      let other = studies.find((s) => s.id === p.id);
      if (!other) {
        const r = await api<{ study: ViewerStudy }>(`/api/imaging/dicom/studies/${p.id}`);
        if (!r) return;
        other = { ...r.study, series: r.study.series.map((s) => ({ ...s, instances: s.instances.map((i) => ({ id: i.id, number: (i as { number?: number | null; instanceNumber?: number | null }).number ?? (i as { instanceNumber?: number | null }).instanceNumber ?? null, frames: i.frames })) })) };
        setStudies((s) => [...s, other!]);
      }
      const target = layout < 2 ? 1 : Math.min(active + 1, layout - 1);
      if (layout < 2) setLayout(2);
      const cur = seriesOf(cells[active]);
      const match = other.series.find((s) => s.modality === cur?.modality && (s.description ?? "") === (cur?.description ?? "")) ?? other.series[0];
      if (match) setCells((c) => c.map((x, n) => (n === target ? { studyId: other!.id, seriesId: match.id } : x)));
      setActive(target);
      setTimeout(() => void loadStudyExtras(other!.id), 300);
    },
    [active, api, cells, layout, loadStudyExtras, seriesOf, studies],
  );

  // ── MPR ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const startMpr = useCallback(async () => {
    const lib = cs.current;
    const cell = cells[active];
    const s = seriesOf(cell);
    if (!lib || !s) return;
    const ids = idsOf(s);
    setMprState({ status: "loading", done: 0, total: ids.length, message: "" });
    let done = 0;
    try {
      // El cargador de volúmenes necesita la geometría de todos los cortes: se leen antes.
      await Promise.all(
        ids.map((id) =>
          lib.core.imageLoader.loadAndCacheImage(id).then(() => {
            done++;
            if (done % 5 === 0 || done === ids.length) setMprState((m) => ({ ...m, done }));
          }),
        ),
      );
    } catch {
      setMprState({ status: "error", done, total: ids.length, message: "No se pudieron leer todos los cortes de la serie." });
      return;
    }
    const geometry = ids.map((id) => {
      const plane = lib.core.metaData.get("imagePlaneModule", id) as { rows?: number; columns?: number; imageOrientationPatient?: number[]; imagePositionPatient?: number[] } | undefined;
      const general = lib.core.metaData.get("generalSeriesModule", id) as { modality?: string } | undefined;
      return { rows: plane?.rows ?? null, columns: plane?.columns ?? null, orientation: plane?.imageOrientationPatient ?? null, position: plane?.imagePositionPatient ?? null, modality: general?.modality ?? s.modality };
    });
    const fit = volumeSuitability(geometry);
    if (!fit.ok) {
      setMprState({ status: "error", done, total: ids.length, message: fit.reason });
      return;
    }
    setMprState((m) => ({ ...m, status: "ready" }));
    setMpr({ studyId: cell.studyId, seriesId: s.id });
  }, [active, cells, idsOf, seriesOf]);

  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || !mpr) return;
    const { core, tools } = lib;
    const engine = core.getRenderingEngine(ENGINE_ID)!;
    const s = studies.find((x) => x.id === mpr.studyId)?.series.find((x) => x.id === mpr.seriesId);
    if (!s) return;
    let cancelled = false;
    for (let i = 0; i < 4; i++) {
      try {
        engine.disableElement(vpId(i));
      } catch {
        /* no estaba */
      }
    }
    const axes = [core.Enums.OrientationAxis.AXIAL, core.Enums.OrientationAxis.SAGITTAL, core.Enums.OrientationAxis.CORONAL];
    engine.setViewports(
      axes.map((orientation, i) => ({
        viewportId: mprId(i),
        type: core.Enums.ViewportType.ORTHOGRAPHIC,
        element: mprEls.current[i]!,
        defaultOptions: { orientation, background: [0, 0, 0] as Types.Point3 },
      })),
    );
    for (const el of mprEls.current) if (el) el.oncontextmenu = (e) => e.preventDefault();
    tools.ToolGroupManager.destroyToolGroup(MPR_GROUP);
    const group = tools.ToolGroupManager.createToolGroup(MPR_GROUP)!;
    const names = TOOL_CLASS(tools);
    for (const k of ["WindowLevel", "Pan", "Zoom", "Crosshairs"] as const) group.addTool(names[k].toolName);
    group.addTool(tools.StackScrollTool.toolName);
    for (let i = 0; i < 3; i++) group.addViewport(mprId(i), ENGINE_ID);
    const volumeId = `cornerstoneStreamingImageVolume:zs-${s.id}`;
    (async () => {
      try {
        const volume = await core.volumeLoader.createAndCacheVolume(volumeId, { imageIds: idsOf(s) });
        (volume as { load?: () => void }).load?.();
        if (cancelled) return;
        await core.setVolumesForViewports(engine, [{ volumeId }], [0, 1, 2].map(mprId));
        setTool("Crosshairs");
        bindTools(MPR_GROUP, "Crosshairs");
        engine.renderViewports([0, 1, 2].map(mprId));
      } catch (e) {
        console.error("[dicom] mpr", e);
        if (!cancelled) setMprState({ status: "error", done: 0, total: 0, message: "No se pudo armar la reconstrucción con esta serie." });
      }
    })();
    return () => {
      cancelled = true;
      tools.ToolGroupManager.destroyToolGroup(MPR_GROUP);
      for (let i = 0; i < 3; i++) {
        try {
          engine.disableElement(mprId(i));
        } catch {
          /* ya desmontado */
        }
      }
    };
  }, [mpr, ready, studies, idsOf, bindTools]);

  const exitMpr = useCallback(() => {
    setMpr(null);
    setMprState({ status: "idle", done: 0, total: 0, message: "" });
    setTool("WindowLevel");
  }, []);

  // ── Exportar ───────────────────────────────────────────────────────────────────────────────────────────────────
  const exportImage = useCallback(
    async (format: "png" | "jpeg", withAnnotations: boolean) => {
      setMenu(null);
      const vp = viewport(active);
      const el = cellEls.current[active];
      if (!vp || !el) return;
      vp.render();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const canvas = vp.getCanvas() as HTMLCanvasElement;
      const out = document.createElement("canvas");
      out.width = canvas.width;
      out.height = canvas.height;
      const ctx = out.getContext("2d")!;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(canvas, 0, 0);
      if (withAnnotations) {
        const svg = el.querySelector("svg");
        if (svg) {
          const xml = new XMLSerializer().serializeToString(svg);
          const img = new Image();
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
          try {
            await img.decode();
            ctx.drawImage(img, 0, 0, out.width, out.height);
          } catch {
            flash("error", "No se pudieron agregar las anotaciones a la imagen.");
          }
        }
      }
      // El PNG/JPG no lleva metadatos ni los datos del paciente (están fuera de la imagen, en la interfaz).
      out.toBlob(
        (blob) => {
          if (!blob) return flash("error", "No se pudo exportar la imagen.");
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `imagen-${(infos[active]?.index ?? 0) + 1}.${format === "png" ? "png" : "jpg"}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        },
        `image/${format}`,
        0.92,
      );
    },
    [active, flash, infos, viewport],
  );

  const exportDicom = useCallback(async () => {
    setMenu(null);
    const cur = currentRef();
    if (!cur) return;
    try {
      const res = await fetch(`/api/imaging/dicom/instances/${cur.instanceId}/anonymized`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        return flash("error", body?.error ?? "No se pudo exportar la imagen.");
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "imagen-anonimizada.dcm";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      flash("ok", res.headers.get("X-Zs-Burned-In") === "1" ? "Exportada. Ojo: esta imagen trae datos escritos sobre la imagen que no se pueden borrar." : "Exportada sin datos del paciente.");
    } catch {
      flash("error", "Sin conexión. Revisa tu internet.");
    }
  }, [currentRef, flash]);

  // ── Compartir con el paciente ──────────────────────────────────────────────────────────────────────────────────
  const setShared = useCallback(
    async (shared: boolean) => {
      setMenu(null);
      const r = await api<{ sharedAt: string | null; sharedBy: string | null }>(`/api/imaging/dicom/studies/${study.id}/share`, { json: { shared } });
      if (!r) return;
      setShare({ sharedAt: r.sharedAt, sharedBy: r.sharedBy });
      flash("ok", shared ? "El paciente ya lo ve en su portal (Documentos › Imágenes)." : "El estudio ya no aparece en el portal del paciente.");
    },
    [api, flash, study.id],
  );

  // ── Pantalla completa ──────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const on = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => cs.current?.core.getRenderingEngine(ENGINE_ID)?.resize(true, true), 50);
    };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  }, []);

  // Al cambiar el número de visores, el motor recalcula tamaños.
  useEffect(() => {
    const t = setTimeout(() => cs.current?.core.getRenderingEngine(ENGINE_ID)?.resize(true, true), 30);
    return () => clearTimeout(t);
  }, [layout, mpr]);

  // ── Teclado ────────────────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (ask || (target && /input|textarea|select/i.test(target.tagName))) return;
      const vp = mpr ? null : viewport(active);
      const k = e.key.toLowerCase();
      if (e.key === "Escape") {
        if (help) setHelp(false);
        else if (menu) setMenu(null);
        else if (mpr) exitMpr();
        else if (!document.fullscreenElement) onClose();
      } else if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        undo();
      } else if ((e.key === "ArrowDown" || e.key === "ArrowRight") && vp) {
        e.preventDefault();
        vp.scroll(1);
      } else if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && vp) {
        e.preventDefault();
        vp.scroll(-1);
      } else if (e.key === " " && !mpr) {
        e.preventDefault();
        setCine((c) => ({ ...c, playing: !c.playing }));
      } else if (/^[1-4]$/.test(e.key) && !mpr) setLayout(Number(e.key));
      else if (e.key === "?") setHelp((h) => !h);
      else if (k === "f") toggleFullscreen();
      else if (k === "r") act("reset");
      else if (k === "i") act("invert");
      else if (k === "w") setTool("WindowLevel");
      else if (k === "p") setTool("Pan");
      else if (k === "z") setTool("Zoom");
      else if (!portal && !mpr) {
        const map: Record<string, Tool> = { l: "Length", a: "Angle", c: "CobbAngle", e: "EllipticalROI", h: "Probe", t: "ArrowAnnotate", b: "Eraser" };
        if (map[k]) setTool(map[k]);
        else if (k === "k") void toggleKey();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, active, ask, exitMpr, help, menu, mpr, onClose, portal, toggleFullscreen, toggleKey, undo, viewport]);

  // ── Interfaz ───────────────────────────────────────────────────────────────────────────────────────────────────
  const btn = (on: boolean) => `inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition ${on ? "bg-white text-black" : "text-white/80 hover:bg-white/10 hover:text-white"}`;
  const activeSeries = seriesOf(cells[active]);
  const isCT = activeSeries?.modality === "CT" || study.modalities.includes("CT");
  const grid = layout === 1 ? "grid-cols-1" : layout === 2 ? "grid-cols-2" : layout === 3 ? "grid-cols-3" : "grid-cols-2 grid-rows-2";
  const studyLabel = (id: string) => {
    const s = studies.find((x) => x.id === id);
    return id === study.id ? "Este estudio" : `Anterior · ${dateCl(s?.studyDate ?? null) || "sin fecha"}`;
  };
  const annotationTools: AnnotationToolName[] = ["Length", "Angle", "CobbAngle", "EllipticalROI", "RectangleROI", "PlanarFreehandROI", "Probe", "ArrowAnnotate", "Label"];
  const toolLabel = (t: Tool) => (t in ANNOTATION_TOOLS ? ANNOTATION_TOOLS[t as AnnotationToolName] : t === "Eraser" ? "Borrar" : t === "Crosshairs" ? "Líneas de referencia" : t === "Pan" ? "Mover" : t === "Zoom" ? "Zoom" : "Ventana");
  const keyHere = (() => {
    const cur = currentRef();
    return cur ? keyImages.some((k) => k.instanceId === cur.instanceId && k.frame === cur.frame) : false;
  })();

  return (
    <div ref={root} className="fixed inset-0 z-[80] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={`Visor DICOM: ${study.description ?? "estudio"}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{privacy || portal ? (portal ? study.description ?? "Estudio" : "Paciente oculto") : study.patientName}</p>
          <p className="truncate text-xs text-white/60">
            {portal ? dateCl(study.studyDate) : study.description ?? "Estudio"} · {study.modalities.join(", ")}
            {share?.sharedAt ? <span className="ml-2 rounded bg-[#50C9D5]/20 px-1.5 py-0.5 text-[#8fe3ea]">Compartido con el paciente</span> : null}
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-1" aria-label="Herramientas">
          {(mpr ? (["Crosshairs", "WindowLevel", "Pan", "Zoom"] as Tool[]) : (["WindowLevel", "Pan", "Zoom"] as Tool[])).map((t) => (
            <button key={t} type="button" className={btn(tool === t)} onClick={() => setTool(t)} title={toolLabel(t)}>
              {t === "WindowLevel" ? <SunMedium className="h-4 w-4" aria-hidden /> : t === "Pan" ? <Hand className="h-4 w-4" aria-hidden /> : t === "Zoom" ? <Search className="h-4 w-4" aria-hidden /> : <Move className="h-4 w-4" aria-hidden />}
              <span className="hidden lg:inline">{toolLabel(t)}</span>
            </button>
          ))}
          {!portal && !mpr ? (
            <div className="relative">
              <button type="button" className={btn(tool in ANNOTATION_TOOLS || tool === "Eraser")} onClick={() => setMenu(menu === "tools" ? null : "tools")} aria-expanded={menu === "tools"}>
                {tool in ANNOTATION_TOOLS || tool === "Eraser" ? toolLabel(tool) : "Medir y anotar"} ▾
              </button>
              {menu === "tools" ? (
                <div className="absolute right-0 top-10 z-20 w-56 rounded-xl bg-white p-1 text-sm text-black shadow-xl" role="menu">
                  {annotationTools.map((t) => (
                    <button key={t} type="button" role="menuitem" className={`block w-full rounded-lg px-3 py-1.5 text-left hover:bg-black/5 ${tool === t ? "font-semibold" : ""}`} onClick={() => { setTool(t); setMenu(null); }}>
                      {ANNOTATION_TOOLS[t]}
                    </button>
                  ))}
                  <hr className="my-1" />
                  <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-black/5" onClick={() => { setTool("Eraser"); setMenu(null); }}>
                    <Eraser className="h-4 w-4" aria-hidden /> Borrar (clic sobre la medición)
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {!portal && !mpr ? (
            <button type="button" className={btn(false)} onClick={undo} title="Deshacer (Ctrl+Z)">
              <Undo2 className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
          <span className="mx-1 h-6 w-px bg-white/15" aria-hidden />
          {isCT && !mpr ? (
            <select
              className="h-9 rounded-lg bg-white/10 px-2 text-xs text-white"
              aria-label="Preajuste de ventana"
              defaultValue=""
              onChange={(e) => {
                const p = PRESETS[Number(e.target.value)];
                if (p) act(p);
                e.target.value = "";
              }}
            >
              <option value="" disabled>
                Preajustes TC
              </option>
              {PRESETS.map((p, i) => (
                <option key={p.label} value={i} className="text-black">
                  {p.label}
                </option>
              ))}
            </select>
          ) : null}
          {!mpr ? (
            <>
              <button type="button" className={btn(false)} onClick={() => act("rotate")} title="Rotar 90°">
                <RotateCw className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={btn(false)} onClick={() => act("flip")} title="Voltear horizontal">
                <FlipHorizontal2 className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={btn(false)} onClick={() => act("invert")} title="Invertir (I)">
                <Contrast className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={btn(false)} onClick={() => act("reset")} title="Restablecer (R)">
                Restablecer
              </button>
              <span className="mx-1 h-6 w-px bg-white/15" aria-hidden />
              <button type="button" className={btn(cine.playing)} onClick={() => setCine((c) => ({ ...c, playing: !c.playing }))} title="Reproducir la serie (Espacio)">
                {cine.playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
              </button>
              <select className="h-9 rounded-lg bg-white/10 px-1 text-xs text-white" aria-label="Velocidad (imágenes por segundo)" value={cine.fps} onChange={(e) => setCine((c) => ({ ...c, fps: Number(e.target.value) }))}>
                {FPS.map((f) => (
                  <option key={f} value={f} className="text-black">
                    {f} img/s
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs text-white/80">
                <input type="checkbox" checked={cine.loop} onChange={(e) => setCine((c) => ({ ...c, loop: e.target.checked }))} /> Bucle
              </label>
              <span className="mx-1 h-6 w-px bg-white/15" aria-hidden />
              <select className="h-9 rounded-lg bg-white/10 px-1 text-xs text-white" aria-label="Número de visores" value={layout} onChange={(e) => setLayout(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n} className="text-black">
                    {n} {n === 1 ? "visor" : "visores"}
                  </option>
                ))}
              </select>
              {layout > 1 ? (
                <span className="flex items-center gap-1 text-xs text-white/80" title="Sincronizar los visores">
                  <Link2 className="h-4 w-4" aria-hidden />
                  {(["scroll", "voi", "zoom"] as const).map((k) => (
                    <label key={k} className="flex items-center gap-0.5">
                      <input type="checkbox" checked={sync[k]} onChange={(e) => setSync((s) => ({ ...s, [k]: e.target.checked }))} />
                      {k === "scroll" ? "Cortes" : k === "voi" ? "Ventana" : "Zoom"}
                    </label>
                  ))}
                </span>
              ) : null}
            </>
          ) : null}
          {!portal ? (
            <>
              {mpr ? (
                <button type="button" className={btn(true)} onClick={exitMpr}>
                  Salir de MPR
                </button>
              ) : (
                <button type="button" className={btn(false)} onClick={() => void startMpr()} title="Reconstrucción axial, coronal y sagital (TC y RM)">
                  <Box className="h-4 w-4" aria-hidden /> MPR
                </button>
              )}
              {!mpr ? (
                <div className="relative">
                  <button type="button" className={btn(menu === "compare")} onClick={() => void openPriors()}>
                    Comparar
                  </button>
                  {menu === "compare" ? (
                    <div className="absolute right-0 top-10 z-20 w-72 rounded-xl bg-white p-2 text-sm text-black shadow-xl">
                      <p className="px-2 pb-1 text-xs font-semibold text-black/60">Estudios anteriores del paciente</p>
                      {priors === null ? <p className="px-2 py-1 text-xs">Cargando…</p> : null}
                      {priors?.length === 0 ? <p className="px-2 py-1 text-xs">No hay estudios anteriores de la misma modalidad.</p> : null}
                      {priors?.map((p) => (
                        <button key={p.id} type="button" className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-black/5" onClick={() => void compareWith(p)}>
                          <b>{dateCl(p.studyDate) || "Sin fecha"}</b> · {p.modalities.join(", ")}
                          <span className="block truncate text-xs text-black/60">{p.description ?? "Estudio"}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <button type="button" className={btn(keyHere)} onClick={() => void toggleKey()} title="Imagen clave (K)" disabled={Boolean(mpr)}>
                <Star className="h-4 w-4" aria-hidden fill={keyHere ? "currentColor" : "none"} />
              </button>
              {!mpr ? (
                <div className="relative">
                  <button type="button" className={btn(menu === "export")} onClick={() => setMenu(menu === "export" ? null : "export")} title="Exportar">
                    <Download className="h-4 w-4" aria-hidden />
                  </button>
                  {menu === "export" ? (
                    <div className="absolute right-0 top-10 z-20 w-72 rounded-xl bg-white p-1 text-sm text-black shadow-xl" role="menu">
                      {(
                        [
                          ["png", true, "PNG con anotaciones"],
                          ["png", false, "PNG sin anotaciones"],
                          ["jpeg", true, "JPG con anotaciones"],
                          ["jpeg", false, "JPG sin anotaciones"],
                        ] as const
                      ).map(([f, w, label]) => (
                        <button key={label} type="button" role="menuitem" className="block w-full rounded-lg px-3 py-1.5 text-left hover:bg-black/5" onClick={() => void exportImage(f, w)}>
                          {label}
                        </button>
                      ))}
                      <p className="px-3 pb-1 text-[11px] text-black/55">Las imágenes PNG y JPG no llevan datos del paciente.</p>
                      <hr className="my-1" />
                      <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-1.5 text-left hover:bg-black/5" onClick={() => void exportDicom()}>
                        DICOM anonimizado (esta imagen)
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="relative">
                <button type="button" className={btn(Boolean(share?.sharedAt))} onClick={() => setMenu(menu === "share" ? null : "share")} title="Compartir con el paciente">
                  <Share2 className="h-4 w-4" aria-hidden />
                </button>
                {menu === "share" ? (
                  <div className="absolute right-0 top-10 z-20 w-80 rounded-xl bg-white p-3 text-sm text-black shadow-xl">
                    <p className="font-semibold">Compartir con el paciente</p>
                    {share?.sharedAt ? (
                      <>
                        <p className="mt-1 text-xs text-black/70">
                          Compartido el {dateTimeCl(share.sharedAt)}
                          {share.sharedBy ? ` por ${share.sharedBy}` : ""}. El paciente lo ve en su portal (Documentos › Imágenes), solo para mirar.
                        </p>
                        <button type="button" className="mt-2 rounded-full border border-black/15 px-3 py-1.5 text-xs font-semibold" onClick={() => void setShared(false)}>
                          Dejar de compartir
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="mt-1 text-xs text-black/70">El paciente podrá verlo en su portal (Documentos › Imágenes) con un visor de solo lectura. Queda registrado quién lo compartió y cuándo.</p>
                        <button type="button" className="mt-2 rounded-full bg-[#50C9D5] px-3 py-1.5 text-xs font-semibold text-[#0d1b2a]" onClick={() => void setShared(true)}>
                          Compartir
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
              </div>
              <button type="button" className={btn(privacy)} onClick={() => setPrivacy((p) => !p)} title="Modo presentación: oculta los datos del paciente">
                Ocultar paciente
              </button>
            </>
          ) : null}
          <button type="button" className={btn(fullscreen)} onClick={toggleFullscreen} title="Pantalla completa (F)">
            {fullscreen ? <Minimize className="h-4 w-4" aria-hidden /> : <Maximize className="h-4 w-4" aria-hidden />}
          </button>
          <button type="button" className={btn(help)} onClick={() => setHelp((h) => !h)} title="Atajos (?)">
            <Keyboard className="h-4 w-4" aria-hidden />
          </button>
        </nav>
        <button type="button" onClick={onClose} className="ml-1 grid h-9 w-9 place-items-center rounded-lg text-white/80 hover:bg-white/10" aria-label="Cerrar visor (Esc)">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col border-r border-white/10 md:flex" aria-label="Series y mediciones">
          {!portal ? (
            <div className="flex gap-1 border-b border-white/10 p-1.5 text-xs">
              {(["series", "measures", "keys"] as const).map((p) => (
                <button key={p} type="button" className={`flex-1 rounded-md px-2 py-1 ${panel === p ? "bg-white/15 text-white" : "text-white/60 hover:bg-white/10"}`} onClick={() => setPanel(p)}>
                  {p === "series" ? "Series" : p === "measures" ? `Medidas (${saved.length})` : `Clave (${keyImages.length})`}
                </button>
              ))}
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {panel === "series" || portal
              ? studies.map((st) => (
                  <div key={st.id} className="mb-2">
                    {studies.length > 1 ? <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-white/50">{studyLabel(st.id)}</p> : null}
                    <ul className="flex flex-col gap-1">
                      {st.series.map((s) => {
                        const on = cells[active]?.seriesId === s.id;
                        return (
                          <li key={s.id}>
                            <button
                              type="button"
                              onClick={() => {
                                if (mpr) exitMpr();
                                setCells((c) => c.map((x, n) => (n === active ? { studyId: st.id, seriesId: s.id } : x)));
                              }}
                              className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${on ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10"}`}
                              aria-current={on}
                            >
                              <span className="block font-semibold">
                                {s.modality ?? "—"} · Serie {s.seriesNumber ?? "—"}
                              </span>
                              <span className="block truncate text-white/60">{s.description || "Sin descripción"}</span>
                              <span className="block text-white/50">{s.instances.reduce((n, i) => n + Math.max(1, i.frames), 0)} imágenes</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              : null}
            {panel === "measures" && !portal ? (
              saved.length ? (
                <ul className="flex flex-col gap-1 text-xs">
                  {saved.map((a) => (
                    <li key={a.uid}>
                      <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-white/80 hover:bg-white/10" onClick={() => void jumpTo(a.seriesId, a.ref.instanceId, a.ref.frame)}>
                        <span className="block font-semibold">
                          {ANNOTATION_TOOLS[a.toolName]}
                          {a.data?.text || a.data?.label ? ` · ${a.data.text || a.data.label}` : ""}
                        </span>
                        <span className="block text-white/55">
                          {a.authorName} · {a.createdAt ? dateTimeCl(a.createdAt) : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-2 text-xs text-white/60">Sin mediciones guardadas. Elige una herramienta en «Medir y anotar»: se guardan solas con tu nombre y la fecha.</p>
              )
            ) : null}
            {panel === "keys" && !portal ? (
              keyImages.length ? (
                <ul className="flex flex-col gap-1 text-xs">
                  {keyImages.map((k) => {
                    const s = study.series.find((x) => x.id === k.seriesId);
                    const pos = s ? s.instances.findIndex((i) => i.id === k.instanceId) + 1 : 0;
                    return (
                      <li key={k.id}>
                        <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-white/80 hover:bg-white/10" onClick={() => void jumpTo(k.seriesId, k.instanceId, k.frame)}>
                          <span className="flex items-center gap-1 font-semibold">
                            <Star className="h-3 w-3" fill="currentColor" aria-hidden /> Serie {s?.seriesNumber ?? "—"} · imagen {pos + k.frame}
                          </span>
                          <span className="block text-white/55">
                            {k.authorName} · {dateTimeCl(k.createdAt)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-2 text-xs text-white/60">Marca las imágenes importantes con la estrella (K) para verlas aquí.</p>
              )
            ) : null}
          </div>
        </aside>

        <div className="relative min-w-0 flex-1">
          {/* Visores en pila */}
          <div className={`absolute inset-0 grid gap-px bg-white/10 ${grid} ${mpr ? "invisible" : ""}`}>
            {[0, 1, 2, 3].map((i) => {
              const s = seriesOf(cells[i]);
              const info = infos[i];
              return (
                <div key={i} className={`relative bg-black ${i < layout ? "" : "hidden"} ${layout > 1 && i === active ? "outline outline-2 -outline-offset-2 outline-[#50C9D5]" : ""}`} onPointerDown={() => setActive(i)}>
                  <div ref={(el) => { cellEls.current[i] = el; }} className="absolute inset-0 touch-none" />
                  {cellError[i] ? <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">No se pudo mostrar esta serie. Puede que el formato de compresión no sea compatible.</p> : null}
                  <div className="pointer-events-none absolute left-2 top-1.5 text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
                    {!privacy && !portal && i === 0 ? <p>{study.patientName}</p> : null}
                    {layout > 1 ? <p className="text-[#8fe3ea]">{studyLabel(cells[i].studyId)}</p> : <p>{dateCl(study.studyDate)}</p>}
                    <p>{s?.description ?? ""}</p>
                  </div>
                  <div className="pointer-events-none absolute bottom-1.5 left-2 text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
                    <p>
                      Imagen {info.total ? info.index + 1 : 0} / {info.total}
                    </p>
                    {info.spacing ? <p className="text-amber-300">{info.spacing}</p> : null}
                  </div>
                  <div className="pointer-events-none absolute bottom-1.5 right-8 text-right text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
                    <p>
                      V: {info.ww} N: {info.wc}
                    </p>
                    <p>Zoom {Math.round(info.zoom * 100)} %</p>
                  </div>
                  {info.total > 1 && i < layout ? (
                    <input
                      type="range"
                      min={0}
                      max={info.total - 1}
                      value={info.index}
                      onChange={(e) => void viewport(i)?.setImageIdIndex(Number(e.target.value))}
                      className="absolute right-1 top-1/2 h-40 -translate-y-1/2 [writing-mode:vertical-lr]"
                      aria-label="Corte"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* MPR */}
          <div className={`absolute inset-0 grid grid-cols-3 gap-px bg-white/10 ${mpr ? "" : "invisible"}`} aria-hidden={!mpr}>
            {["Axial", "Sagital", "Coronal"].map((label, i) => (
              <div key={label} className="relative bg-black">
                <div ref={(el) => { mprEls.current[i] = el; }} className="absolute inset-0 touch-none" />
                <p className="pointer-events-none absolute left-2 top-1.5 text-xs text-[#8fe3ea] [text-shadow:0_1px_2px_#000]">{label}</p>
              </div>
            ))}
          </div>

          {ready === "loading" ? (
            <p className="absolute inset-0 grid place-items-center text-sm text-white/70">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abriendo el visor…
              </span>
            </p>
          ) : null}
          {ready === "error" ? <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">No se pudo iniciar el visor en este navegador.</p> : null}
          {mprState.status === "loading" ? (
            <div className="absolute inset-x-0 top-4 mx-auto w-80 rounded-xl bg-white/95 p-3 text-sm text-black shadow-xl">
              <p className="font-semibold">Preparando la reconstrucción…</p>
              <p className="text-xs text-black/60">
                Leyendo cortes: {mprState.done} de {mprState.total}
              </p>
            </div>
          ) : null}
          {mprState.status === "error" ? (
            <div className="absolute inset-x-0 top-4 mx-auto w-96 rounded-xl bg-white/95 p-3 text-sm text-black shadow-xl" role="alert">
              <p className="font-semibold">Esta serie no sirve para MPR</p>
              <p className="text-xs text-black/70">{mprState.message}</p>
              <button type="button" className="mt-2 rounded-full border border-black/15 px-3 py-1 text-xs font-semibold" onClick={exitMpr}>
                Entendido
              </button>
            </div>
          ) : null}
          {notice ? (
            <p role="status" className={`absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium shadow-xl ${notice.tone === "ok" ? "bg-white text-black" : "bg-red-600 text-white"}`}>
              {notice.text}
            </p>
          ) : null}
          {help ? (
            <div className="absolute right-4 top-4 z-30 w-80 rounded-xl bg-white/95 p-4 text-sm text-black shadow-xl">
              <p className="mb-2 font-semibold">Atajos</p>
              <ul className="space-y-1 text-xs">
                <li>Rueda o flechas: cambiar de corte</li>
                <li>Botón izquierdo: la herramienta elegida · central: mover · derecho: zoom</li>
                <li>W ventana · P mover · Z zoom</li>
                {!portal ? <li>L longitud · A ángulo · C Cobb · E elipse · H sonda HU · T flecha con texto · B borrar</li> : null}
                {!portal ? <li>Ctrl+Z deshacer · K imagen clave</li> : null}
                <li>Espacio: reproducir o pausar · 1 a 4: número de visores</li>
                <li>F pantalla completa · R restablecer · I invertir · Esc cerrar</li>
                <li>Tablet: un dedo = herramienta elegida · pellizcar = zoom · tres dedos = ventana y nivel</li>
              </ul>
            </div>
          ) : null}
          {ask ? (
            <form
              className="absolute left-1/2 top-1/3 z-40 w-80 -translate-x-1/2 rounded-xl bg-white p-4 text-sm text-black shadow-2xl"
              onSubmit={(e) => {
                e.preventDefault();
                ask.resolve(askValue.trim() || null);
                setAsk(null);
              }}
            >
              <label className="block font-semibold">
                {ask.title}
                <input autoFocus maxLength={300} className="mt-2 w-full rounded-lg border border-black/20 px-3 py-2 font-normal" value={askValue} onChange={(e) => setAskValue(e.target.value)} />
              </label>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  className="rounded-full border border-black/15 px-3 py-1.5 text-xs font-semibold"
                  onClick={() => {
                    ask.resolve(null);
                    setAsk(null);
                  }}
                >
                  Cancelar
                </button>
                <button type="submit" className="rounded-full bg-[#50C9D5] px-3 py-1.5 text-xs font-semibold text-[#0d1b2a]">
                  Listo
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}
