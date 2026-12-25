"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  Box,
  ChevronLeft,
  ChevronRight,
  Circle,
  Contrast,
  Download,
  Ellipsis,
  Eraser,
  EyeOff,
  FileText,
  FlipHorizontal2,
  Hand,
  ImageDown,
  Keyboard,
  Loader2,
  Maximize,
  Minus,
  Move3d,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Share2,
  Spline,
  Square,
  Star,
  StickyNote,
  SunMedium,
  Thermometer,
  Trash2,
  Triangle,
  Undo2,
  X,
  ZoomIn,
} from "lucide-react";
import type { Types } from "@cornerstonejs/core";
import { useFocusTrap } from "@/presentation/common/dialogs/useFocusTrap";
import { isScanner, isXray, modalityName, studyTitle, studyTypeName } from "@/lib/imaging/modality";
import type { Scale } from "@/lib/imaging/scale";
import { ANNOTATION_TOOLS, imageIdFor, imageRefOf, toCornerstoneAnnotation, volumeSuitability, type AnnotationToolName, type StoredAnnotation } from "@/lib/imaging/viewerAnnotations";
import { canUsePlanes, drawThumb, ensureCornerstone, forgetImages, measureValue, scaleOf, TOOL_CLASS, toolConfig, type Cs, type CsTools } from "./cornerstone";
import ReadingPanel from "./ReadingPanel";
import { MainButton, Option, Question, RemoveSheet, SeriesStrip, Sheet, SheetGroup, SheetRow, Slider, TextQuestion, type StripItem } from "./ViewerParts";

/**
 * Visor de imágenes médicas, a pantalla completa dentro de la app.
 *
 * Cinco botones con su palabra (Mover, Acercar, Contraste, Medir, Comparar); cada uno abre sus opciones en una fila y lo
 * que se usa poco vive en «Más». «Lectura» abre al lado el informe del centro y lo que escribe el profesional.
 * Las medidas se guardan solas y dicen si sus milímetros son reales. En el portal es solo para mirar.
 *
 * Mouse: botón izquierdo = lo elegido, central = mover, derecho = acercar, rueda = pasar imágenes (o acercar si hay una).
 * Pantalla táctil: un dedo = lo elegido, dos dedos = acercar.
 */

export type ViewerSeries = { id: string; modality: string | null; description: string | null; seriesNumber: number | null; thumb?: string | null; instances: Array<{ id: string; number: number | null; frames: number }> };
export type ViewerStudy = {
  id: string;
  patientId?: string;
  patientName: string;
  description: string | null;
  studyDate: string | null;
  modalities: string[];
  series: ViewerSeries[];
  /** Fila de la ficha: sin ella no hay lectura (portal). */
  imagingId?: string | null;
  /** Informe en PDF que venía en el CD. */
  reportUrl?: string | null;
  /** Qué tanto calzaba el nombre del archivo con la ficha al subirlo (90 o más: calza). */
  matchScore?: number | null;
  dicomPatient?: { name?: string | null } | null;
};

type NavTool = "WindowLevel" | "Pan" | "Zoom";
type Tool = NavTool | AnnotationToolName | "Eraser" | "Crosshairs";
type Row = "zoom" | "contrast" | "measure" | "compare" | null;
type Saved = StoredAnnotation & { authorName: string; createdAt: string; updatedAt: string; canEdit: boolean };
type KeyImage = { id: string; seriesId: string; instanceId: string; frame: number; note: string | null; authorName: string; createdAt: string };
type Prior = { id: string; description: string | null; studyDate: string | null; modalities: string[]; sameType: boolean };
type Cell = { studyId: string; seriesId: string; start?: number };
type CellInfo = { index: number; total: number; ww: number; wc: number; invert: boolean; zoom: number; scale: Scale | null };
type CellLoad = { state: "idle" | "loading" | "ok" | "error"; percent: number | null; message?: string };

const PRESETS: Array<{ label: string; ww: number; wc: number }> = [
  { label: "Partes blandas", ww: 400, wc: 40 },
  { label: "Pulmón", ww: 1500, wc: -600 },
  { label: "Hueso", ww: 2000, wc: 300 },
  { label: "Cerebro", ww: 80, wc: 40 },
  { label: "Abdomen", ww: 350, wc: 50 },
];
const MEASURES: Array<{ tool: AnnotationToolName; label: string; icon: typeof Ruler; scanner?: boolean }> = [
  { tool: "Length", label: "Distancia", icon: Ruler },
  { tool: "Angle", label: "Ángulo", icon: Triangle },
  { tool: "CobbAngle", label: "Ángulo de columna", icon: ArrowUpRight },
  { tool: "EllipticalROI", label: "Área", icon: Circle },
  { tool: "Probe", label: "Densidad", icon: Thermometer, scanner: true },
  { tool: "ArrowAnnotate", label: "Nota", icon: StickyNote },
];
/** Un solo botón «Área»; al tocarlo aparecen las tres formas. */
const AREAS: Array<{ tool: AnnotationToolName; label: string; icon: typeof Ruler }> = [
  { tool: "EllipticalROI", label: "Área redonda", icon: Circle },
  { tool: "RectangleROI", label: "Área rectangular", icon: Square },
  { tool: "PlanarFreehandROI", label: "Área a mano", icon: Spline },
];
const isArea = (tool: unknown) => AREAS.some((a) => a.tool === tool);
const SPEEDS = [
  { fps: 5, label: "Lento" },
  { fps: 12, label: "Normal" },
  { fps: 25, label: "Rápido" },
];
const ENGINE_ID = "zensya-dicom";
const STACK_GROUP = "zensya-dicom-stack";
const MPR_GROUP = "zensya-dicom-mpr";
const SYNC = { voi: "zensya-sync-voi", zoom: "zensya-sync-zoom" } as const;
const CELLS = [0, 1, 2, 3];
const vpId = (i: number) => `zensya-dicom-vp-${i}`;
const mprId = (i: number) => `zensya-dicom-mpr-${i}`;
const EMPTY_INFO: CellInfo = { index: 0, total: 0, ww: 0, wc: 0, invert: false, zoom: 1, scale: null };
const IDLE: CellLoad = { state: "idle", percent: null };
/** Reintentos solos de una medida que no se guardó, en segundos. */
const RETRY = [4, 12, 30];

const dateCl = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(iso)) : "Sin fecha");
const imagesIn = (s: ViewerSeries) => s.instances.reduce((n, i) => n + Math.max(1, i.frames), 0);
const imagesText = (n: number) => `${n} ${n === 1 ? "imagen" : "imágenes"}`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Radiografía de frente y de lado: en una pantalla ancha se abren juntas. */
function initialView(study: ViewerStudy): { layout: number; cells: Cell[] } {
  const images = study.series.flatMap((s) => Array.from({ length: imagesIn(s) }, (_, i) => ({ seriesId: s.id, start: i })));
  const cell = (i: number): Cell => ({ studyId: study.id, seriesId: images[i]?.seriesId ?? study.series[0]?.id ?? "", start: images[i]?.start });
  const pair = images.length === 2 && study.series.every((s) => isXray(s.modality)) && window.innerWidth >= 1024;
  if (pair) return { layout: 2, cells: [cell(0), cell(1), cell(0), cell(1)] };
  return { layout: 1, cells: CELLS.map(() => ({ studyId: study.id, seriesId: study.series[0]?.id ?? "" })) };
}

/** Por qué no se pudo abrir una imagen, en palabras. */
function failText(e: unknown): string {
  const seen: unknown[] = [e];
  for (let i = 0; i < seen.length && i < 12; i++) {
    const v = seen[i] as { status?: unknown; error?: unknown; request?: unknown; reason?: unknown } | null;
    if (!v || typeof v !== "object") continue;
    if (typeof v.status === "number") {
      if (v.status === 401 || v.status === 423) return "Tu sesión se bloqueó. Entra de nuevo y toca «Reintentar».";
      if (v.status === 403 || v.status === 404) return "No tienes acceso a esta imagen o ya no está guardada.";
      return "No se pudo descargar la imagen. Revisa tu internet y toca «Reintentar».";
    }
    seen.push(v.error, v.request, v.reason);
  }
  if (!navigator.onLine) return "Estás sin internet. Cuando vuelva, toca «Reintentar».";
  return "La imagen viene en un formato que el navegador no puede mostrar. Pídele al centro el estudio sin comprimir.";
}

export default function DicomViewer({
  study,
  onClose,
  mode = "clinic",
  portalSlug,
  onRemove,
  onChanged,
}: {
  study: ViewerStudy;
  onClose: () => void;
  mode?: "clinic" | "portal";
  portalSlug?: string;
  /** Quita el estudio de la ficha. Falla con un mensaje para mostrar. */
  onRemove?: (reason: string) => Promise<void>;
  /** Se guardó una lectura o cambió lo que ve el paciente. */
  onChanged?: () => void;
}) {
  const portal = mode === "portal";
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const cellEls = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);
  const mprEls = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const cs = useRef<Cs | null>(null);
  /** Casillas encendidas en el motor y cómo apagar sus avisos. */
  const enabled = useRef(new Map<number, () => void>());
  const loaded = useRef<string[]>(["", "", "", ""]);
  const waiting = useRef<string[]>(["", "", "", ""]);
  const baseVoi = useRef<Array<{ ww: number; wc: number } | null>>([null, null, null, null]);
  const lastIndex = useRef<Array<number | undefined>>([undefined, undefined, undefined, undefined]);
  const link = useRef<number[]>([0, 0, 0, 0]);
  const savedRef = useRef<Map<string, Saved>>(new Map());
  const restoring = useRef<Set<string>>(new Set());
  const undoStack = useRef<Array<{ type: "add" | "remove"; annotation: Record<string, unknown> }>>([]);
  const undoing = useRef(false);
  const saveTimers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => Promise<void> }>());
  const failed = useRef(new Map<string, { annotation: Record<string, unknown>; tries: number; timer?: ReturnType<typeof setTimeout> }>());
  const drawn = useRef(new Set<string>());
  const lastMeasure = useRef<AnnotationToolName>("Length");
  const askRef = useRef<((title: string, initial: string) => Promise<string | null>) | null>(null);

  const first = useMemo(() => initialView(study), [study]);
  const [ready, setReady] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [studies, setStudies] = useState<ViewerStudy[]>([study]);
  const [layout, setLayout] = useState(first.layout);
  const [cells, setCells] = useState<Cell[]>(first.cells);
  const [active, setActive] = useState(0);
  const [tool, setTool] = useState<Tool>("Pan");
  const [row, setRow] = useState<Row>(null);
  const [infos, setInfos] = useState<CellInfo[]>(CELLS.map(() => EMPTY_INFO));
  const [loads, setLoads] = useState<CellLoad[]>(CELLS.map(() => IDLE));
  const [together, setTogether] = useState(false);
  const [cine, setCine] = useState<{ cell: number; fps: number } | null>(null);
  const [planes, setPlanes] = useState<{ studyId: string; seriesId: string } | null>(null);
  const [planesState, setPlanesState] = useState<{ status: "idle" | "loading" | "ready" | "error"; done: number; total: number; message: string }>({ status: "idle", done: 0, total: 0, message: "" });
  const [saved, setSaved] = useState<Saved[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [unsaved, setUnsaved] = useState(0);
  const [keyImages, setKeyImages] = useState<KeyImage[]>([]);
  const [priors, setPriors] = useState<Prior[] | null>(null);
  const [share, setShare] = useState<{ sharedAt: string | null; sharedBy: string | null } | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>(() => Object.fromEntries(study.series.flatMap((s) => (s.thumb ? [[s.id, s.thumb]] : []))));
  const [reading, setReading] = useState(false);
  const [report, setReport] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [help, setHelp] = useState(false);
  const [removing, setRemoving] = useState<"ask" | "busy" | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [ask, setAsk] = useState<{ title: string; initial: string; resolve: (v: string | null) => void } | null>(null);
  const [closing, setClosing] = useState<null | "reading" | "measures">(null);

  // Lo que leen los avisos del motor, que no se vuelven a crear en cada cambio.
  const now = useRef({ active, tool, together, layout });
  now.current = { active, tool, together, layout };

  useFocusTrap(root, true);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const fileBase = portal ? `${location.origin}/api/portal/${portalSlug}/imagenes/instancias/{id}` : `${location.origin}/api/imaging/dicom/instances/{id}/file`;
  const seriesOf = useCallback((c: Cell | undefined) => (c ? studies.find((s) => s.id === c.studyId)?.series.find((x) => x.id === c.seriesId) ?? null : null), [studies]);
  const idsOf = useCallback((s: ViewerSeries) => s.instances.flatMap((i) => Array.from({ length: Math.max(1, i.frames) }, (_, f) => imageIdFor(fileBase, { instanceId: i.id, frame: f }, i.frames))), [fileBase]);
  /** Imagen → estudio y serie, para guardar cada medida en su estudio (también en los que se comparan). */
  const instanceIndex = useMemo(() => {
    const m = new Map<string, { studyId: string; seriesId: string; frames: number }>();
    for (const st of studies) for (const se of st.series) for (const i of se.instances) m.set(i.id, { studyId: st.id, seriesId: se.id, frames: i.frames });
    return m;
  }, [studies]);
  const indexRef = useRef(instanceIndex);
  indexRef.current = instanceIndex;

  const flash = useCallback((tone: "ok" | "error", text: string) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 4500);
  }, []);

  useEffect(() => {
    askRef.current = (title, initial) => new Promise((resolve) => setAsk({ title, initial, resolve }));
    return () => {
      askRef.current = null;
    };
  }, []);

  /** Pedido al servidor sin avisos: quien llama decide qué decir. `status` 0 = sin conexión. */
  const send = useCallback(async <T,>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; body: T } | { ok: false; status: number; error: string }> => {
    try {
      const res = await fetch(url, {
        method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
        headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
        cache: "no-store",
      });
      const body = await res.json().catch(() => null);
      return res.ok && body?.ok ? { ok: true, body: body as T } : { ok: false, status: res.status, error: body?.error ?? "No se pudo completar. Prueba de nuevo." };
    } catch {
      return { ok: false, status: 0, error: "Sin conexión. Revisa tu internet." };
    }
  }, []);
  const api = useCallback(
    async <T,>(url: string, init?: { method?: string; json?: unknown }): Promise<T | null> => {
      const r = await send<T>(url, init);
      if (r.ok) return r.body;
      flash("error", r.error);
      return null;
    },
    [flash, send],
  );

  const viewport = useCallback((i: number) => {
    const engine = cs.current?.core.getRenderingEngine(ENGINE_ID);
    return (engine?.getViewport(vpId(i)) as Types.IStackViewport | undefined) ?? null;
  }, []);

  const refreshInfo = useCallback(
    (i: number) => {
      const vp = viewport(i);
      if (!vp) return;
      const ids = vp.getImageIds();
      if (!ids.length) return;
      const index = vp.getCurrentImageIdIndex();
      const { voiRange, invert } = vp.getProperties();
      lastIndex.current[i] = index;
      const next: CellInfo = {
        index,
        total: ids.length,
        ww: voiRange ? voiRange.upper - voiRange.lower : 0,
        wc: voiRange ? (voiRange.upper + voiRange.lower) / 2 : 0,
        invert: Boolean(invert),
        zoom: vp.getZoom(),
        scale: scaleOf(ids[index]),
      };
      setInfos((prev) => {
        const p = prev[i];
        const same = p.index === next.index && p.total === next.total && p.ww === next.ww && p.wc === next.wc && p.invert === next.invert && Math.abs(p.zoom - next.zoom) < 0.004 && p.scale === next.scale;
        return same ? prev : prev.map((x, n) => (n === i ? next : x));
      });
    },
    [viewport],
  );

  const setLoad = useCallback((i: number, load: CellLoad) => setLoads((all) => all.map((x, n) => (n === i ? load : x))), []);
  const zoomBy = useCallback(
    (i: number, factor: number) => {
      const vp = viewport(i);
      if (!vp) return;
      vp.setZoom(clamp(vp.getZoom() * factor, 0.2, 14));
      vp.render();
      refreshInfo(i);
    },
    [refreshInfo, viewport],
  );

  /** «Mover juntos»: las otras casillas avanzan la misma proporción, aunque tengan distinta cantidad de imágenes. */
  const follow = useCallback(
    (i: number) => {
      const s = now.current;
      if (!s.together || s.active !== i) return;
      const from = viewport(i);
      const n = from?.getImageIds().length ?? 0;
      if (!from || n < 2) return;
      const moved = from.getCurrentImageIdIndex() / (n - 1) - link.current[i];
      for (let j = 0; j < s.layout; j++) {
        const vp = j === i ? null : viewport(j);
        const m = vp?.getImageIds().length ?? 0;
        if (!vp || m < 2) continue;
        const to = clamp(Math.round((link.current[j] + moved) * (m - 1)), 0, m - 1);
        if (to !== vp.getCurrentImageIdIndex()) void vp.setImageIdIndex(to);
      }
    },
    [viewport],
  );

  // ── Motor ──────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let disposed = false;
    setReady("loading");
    ensureCornerstone()
      .then((lib) => {
        if (disposed) return;
        cs.current = lib;
        lib.core.getRenderingEngine(ENGINE_ID)?.destroy();
        new lib.core.RenderingEngine(ENGINE_ID);
        setReady("ready");
      })
      .catch((e) => {
        console.error("[imágenes] no se pudo iniciar el visor", e);
        if (!disposed) setReady("error");
      });
    return () => {
      disposed = true;
    };
  }, [attempt]);

  /** Botón izquierdo (y un dedo) para lo elegido; central, derecho, rueda y dos dedos, siempre lo mismo. */
  const bindTools = useCallback((groupId: string, chosen: Tool) => {
    const lib = cs.current;
    const group = lib?.tools.ToolGroupManager.getToolGroup(groupId);
    if (!lib || !group) return;
    const { tools } = lib;
    const B = tools.Enums.MouseBindings;
    const names = TOOL_CLASS(tools);
    for (const [key, T] of Object.entries(names)) {
      if (!group.hasTool(T.toolName) || key === "Pan" || key === "Zoom" || key === "WindowLevel") continue;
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

  const disableCell = useCallback((i: number) => {
    const off = enabled.current.get(i);
    if (!off) return;
    enabled.current.delete(i);
    off();
    loaded.current[i] = "";
    try {
      cs.current?.core.getRenderingEngine(ENGINE_ID)?.disableElement(vpId(i));
    } catch {
      /* ya no estaba */
    }
  }, []);

  // Casillas: se agregan o se sacan sin tocar las que ya están, así comparar no pierde el acercamiento.
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || planes) return;
    const { core, tools } = lib;
    const engine = core.getRenderingEngine(ENGINE_ID)!;
    let group = tools.ToolGroupManager.getToolGroup(STACK_GROUP);
    if (!group) {
      group = tools.ToolGroupManager.createToolGroup(STACK_GROUP)!;
      const askText = (done: (text: string) => void, title: string, initial = "") => void (askRef.current?.(title, initial) ?? Promise.resolve(null)).then((t) => done(t ?? ""));
      for (const [key, T] of Object.entries(TOOL_CLASS(tools))) {
        if (key === "Crosshairs" || (portal && !["WindowLevel", "Pan", "Zoom"].includes(key))) continue;
        group.addTool(T.toolName, toolConfig(key, askText));
      }
      group.addTool(tools.StackScrollTool.toolName);
    }
    for (const i of CELLS) {
      const el = cellEls.current[i];
      if (i >= layout) disableCell(i);
      if (i >= layout || !el || enabled.current.has(i)) continue;
      engine.enableElement({ viewportId: vpId(i), type: core.Enums.ViewportType.STACK, element: el, defaultOptions: { background: [0, 0, 0] } });
      group.addViewport(vpId(i), ENGINE_ID);
      const off: Array<() => void> = [];
      const on = (name: string, fn: (e: never) => void, options?: AddEventListenerOptions) => {
        el.addEventListener(name, fn as unknown as EventListener, options);
        off.push(() => el.removeEventListener(name, fn as unknown as EventListener, options));
      };
      on("contextmenu", (e: Event) => e.preventDefault());
      on("pointerdown", () => setActive(i));
      on(core.Enums.Events.VOI_MODIFIED, () => refreshInfo(i));
      on(core.Enums.Events.CAMERA_MODIFIED, () => refreshInfo(i));
      on(core.Enums.Events.STACK_NEW_IMAGE, () => {
        refreshInfo(i);
        follow(i);
      });
      // Con una sola imagen la rueda acerca; con varias, las pasa (y con Ctrl acerca).
      on(
        "wheel",
        (e: WheelEvent) => {
          if ((viewport(i)?.getImageIds().length ?? 0) > 1 && !e.ctrlKey) return;
          e.preventDefault();
          e.stopPropagation();
          zoomBy(i, e.deltaY < 0 ? 1.12 : 1 / 1.12);
        },
        { capture: true, passive: false },
      );
      enabled.current.set(i, () => {
        for (const x of off) x();
        try {
          tools.utilities.stackContextPrefetch.disable(el);
          tools.utilities.cine.stopClip(el);
        } catch {
          /* no estaba corriendo */
        }
      });
    }
    bindTools(STACK_GROUP, now.current.tool === "Crosshairs" ? "Pan" : now.current.tool);
  }, [ready, layout, planes, portal, refreshInfo, follow, zoomBy, bindTools, viewport, disableCell]);

  useEffect(() => {
    if (ready === "ready") bindTools(planes ? MPR_GROUP : STACK_GROUP, tool);
  }, [tool, ready, planes, bindTools]);

  // El tamaño manda: abrir la lectura, girar el teléfono o pasar a pantalla completa reacomoda la imagen.
  useEffect(() => {
    const el = stage.current;
    if (ready !== "ready" || !el) return;
    let frame = 0;
    const ob = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const engine = cs.current?.core.getRenderingEngine(ENGINE_ID);
        if (!engine) return;
        // Quien no ha acercado nada espera ver la imagen completa en el espacio nuevo.
        const untouched = CELLS.filter((i) => {
          const vp = enabled.current.has(i) ? viewport(i) : null;
          return vp && vp.getImageIds().length && Math.abs(vp.getZoom() - 1) < 0.02;
        });
        engine.resize(true, true);
        for (const i of untouched) {
          const vp = viewport(i);
          if (!vp) continue;
          const { rotation, flipHorizontal } = vp.getViewPresentation() as { rotation?: number; flipHorizontal?: boolean };
          vp.resetCamera();
          if (rotation || flipHorizontal) vp.setViewPresentation({ rotation, flipHorizontal } as never);
          vp.render();
        }
      });
    });
    ob.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ob.disconnect();
    };
  }, [ready, viewport]);

  // ── Miniaturas: se dibujan la primera vez y quedan guardadas ─────────────────────────────────────────────
  const makeThumb = useCallback(
    async (s: ViewerSeries, studyId: string, imageId: string) => {
      if (s.thumb || drawn.current.has(s.id)) return;
      drawn.current.add(s.id);
      const url = await drawThumb(imageId).catch(() => null);
      if (!url) return;
      setThumbs((t) => ({ ...t, [s.id]: url }));
      if (!portal) void send(`/api/imaging/dicom/studies/${studyId}/thumbnails`, { json: { items: [{ seriesId: s.id, image: url }] } });
    },
    [portal, send],
  );

  // ── Medidas guardadas ───────────────────────────────────────────────────────────────────────────────
  const noteValue = useCallback((annotation: { annotationUID?: string; metadata?: { toolName?: string }; data?: object } | undefined) => {
    if (!annotation?.annotationUID) return;
    const uid = annotation.annotationUID;
    const value = measureValue(annotation.metadata?.toolName ?? "", annotation.data as never);
    setValues((v) => (value && v[uid] !== value ? { ...v, [uid]: value } : v));
  }, []);

  const restoreAnnotations = useCallback(
    (items: Saved[]) => {
      const lib = cs.current;
      if (!lib) return;
      for (const a of items) {
        const info = indexRef.current.get(a.ref.instanceId);
        if (!info || lib.tools.annotation.state.getAnnotation(a.uid)) continue;
        const obj = { ...toCornerstoneAnnotation(a, imageIdFor(fileBase, a.ref, info.frames)), isLocked: !a.canEdit } as unknown as Parameters<CsTools["annotation"]["state"]["addAnnotation"]>[0];
        restoring.current.add(a.uid);
        lib.tools.annotation.state.addAnnotation(obj, (a.metadata.FrameOfReferenceUID ?? cellEls.current[0]) as never);
        setTimeout(() => restoring.current.delete(a.uid), 0);
      }
      lib.core.getRenderingEngine(ENGINE_ID)?.render();
    },
    [fileBase],
  );

  const loadStudyExtras = useCallback(
    async (studyId: string) => {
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
    },
    [api, portal, restoreAnnotations, study.id],
  );

  // Serie de cada casilla.
  const loadCell = useCallback(
    async (i: number) => {
      const lib = cs.current;
      const vp = viewport(i);
      const cell = cells[i];
      const s = seriesOf(cell);
      if (!lib || !vp || !s) return;
      const key = `${cell.studyId}:${s.id}:${cell.start ?? ""}`;
      if (loaded.current[i] === key) return;
      loaded.current[i] = key;
      const ids = idsOf(s);
      // Escáner y resonancia parten al medio, donde está lo que se busca; lo demás, por la primera imagen.
      const start = clamp(cell.start ?? (canUsePlanes(s.modality, ids.length) ? Math.floor(ids.length / 2) : 0), 0, ids.length - 1);
      waiting.current[i] = ids[start];
      setLoad(i, { state: "loading", percent: null });
      try {
        await vp.setStack(ids, start);
        if (loaded.current[i] !== key) return;
        const { voiRange } = vp.getProperties();
        baseVoi.current[i] = voiRange ? { ww: Math.max(1, voiRange.upper - voiRange.lower), wc: (voiRange.upper + voiRange.lower) / 2 } : null;
        vp.render();
        refreshInfo(i);
        setLoad(i, { state: "ok", percent: 100 });
        restoreAnnotations(Array.from(savedRef.current.values()));
        const el = cellEls.current[i];
        if (el && ids.length > 1) lib.tools.utilities.stackContextPrefetch.enable(el);
        await makeThumb(s, cell.studyId, ids[start]);
      } catch (e) {
        if (loaded.current[i] !== key) return;
        console.error("[imágenes] serie", e);
        loaded.current[i] = "";
        setLoad(i, { state: "error", percent: null, message: failText(e) });
      }
    },
    [cells, idsOf, makeThumb, refreshInfo, restoreAnnotations, seriesOf, setLoad, viewport],
  );
  useEffect(() => {
    if (ready !== "ready" || planes) return;
    for (let i = 0; i < layout; i++) void loadCell(i);
  }, [loadCell, layout, ready, planes]);

  // Avance de la descarga.
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib) return;
    const on = (evt: Event) => {
      const d = (evt as CustomEvent).detail as { imageId?: string; percentComplete?: number };
      const id = imageRefOf(d?.imageId)?.instanceId;
      if (!id || !Number.isFinite(d.percentComplete)) return;
      setLoads((all) => all.map((x, i) => (x.state === "loading" && imageRefOf(waiting.current[i])?.instanceId === id ? { ...x, percent: clamp(Math.round(d.percentComplete!), 0, 100) } : x)));
    };
    lib.core.eventTarget.addEventListener("cornerstoneimageloadprogress", on);
    return () => lib.core.eventTarget.removeEventListener("cornerstoneimageloadprogress", on);
  }, [ready]);

  // Con la primera imagen a la vista, se dibujan las miniaturas que falten, de a una.
  const firstShown = loads[0].state === "ok";
  useEffect(() => {
    if (!firstShown) return;
    let stop = false;
    void (async () => {
      for (const s of study.series.slice(0, 16)) {
        if (stop) return;
        const ids = idsOf(s);
        if (ids.length) await makeThumb(s, study.id, ids[Math.floor(ids.length / 2)]);
      }
    })();
    return () => {
      stop = true;
    };
  }, [firstShown, idsOf, makeThumb, study]);

  useEffect(() => {
    if (ready !== "ready" || portal) return;
    void loadStudyExtras(study.id);
    void send<{ sharedAt: string | null; sharedBy: string | null }>(`/api/imaging/dicom/studies/${study.id}/share`).then((r) => r.ok && setShare({ sharedAt: r.body.sharedAt, sharedBy: r.body.sharedBy }));
  }, [ready, portal, study.id, loadStudyExtras, send]);

  // «Mover juntos»: punto de partida, y acercamiento (y contraste, si todo es escáner) a la par.
  const allScanner = cells.slice(0, layout).every((c) => isScanner(seriesOf(c)?.modality));
  useEffect(() => {
    const lib = cs.current;
    if (ready !== "ready" || !lib || planes || !together || layout < 2) return;
    link.current = CELLS.map((i) => {
      const vp = i < layout ? viewport(i) : null;
      const n = vp?.getImageIds().length ?? 0;
      return vp && n > 1 ? vp.getCurrentImageIdIndex() / (n - 1) : 0;
    });
    const { tools } = lib;
    const made = [tools.synchronizers.createZoomPanSynchronizer(SYNC.zoom), allScanner ? tools.synchronizers.createVOISynchronizer(SYNC.voi, { syncInvertState: false, syncColormap: false }) : null];
    for (const s of made) for (let i = 0; s && i < layout; i++) s.add({ renderingEngineId: ENGINE_ID, viewportId: vpId(i) });
    return () => {
      for (const id of Object.values(SYNC)) tools.SynchronizerManager.destroySynchronizer(id);
    };
  }, [together, layout, ready, planes, allScanner, viewport, loads]);

  const remember = useCallback((uid: string, item: Saved | null) => {
    if (item) savedRef.current.set(uid, item);
    else savedRef.current.delete(uid);
    setSaved(Array.from(savedRef.current.values()));
  }, []);

  /** Guarda una medida. Si falla la conexión, lo sigue intentando y avisa mientras no se guarde. */
  const save = useCallback(
    async (annotation: Record<string, unknown>) => {
      const uid = String(annotation.annotationUID);
      const meta = annotation.metadata as { toolName: AnnotationToolName; referencedImageId?: string };
      const ref = imageRefOf(meta.referencedImageId);
      const where = ref ? indexRef.current.get(ref.instanceId) : null;
      if (!ref || !where) return;
      const r = await send<{ item: { createdAt: string; updatedAt: string } }>(`/api/imaging/dicom/studies/${where.studyId}/annotations`, { method: "PUT", json: { seriesId: where.seriesId, annotation } });
      const before = failed.current.get(uid);
      clearTimeout(before?.timer);
      if (r.ok) {
        failed.current.delete(uid);
        setUnsaved(failed.current.size);
        const prev = savedRef.current.get(uid);
        const data = (annotation.data ?? {}) as Saved["data"];
        remember(uid, {
          ...(prev ?? ({} as Saved)),
          uid,
          toolName: meta.toolName,
          seriesId: where.seriesId,
          ref,
          metadata: prev?.metadata ?? {},
          data: { ...(prev?.data ?? { handles: {} }), text: data.text, label: data.label } as Saved["data"],
          authorName: prev?.authorName ?? "Tú",
          createdAt: r.body.item.createdAt,
          updatedAt: r.body.item.updatedAt,
          canEdit: true,
        });
        return;
      }
      // Rechazada de verdad (no es suya, es demasiado grande): insistir no sirve.
      if (r.status >= 400 && r.status < 500 && ![401, 408, 423, 429].includes(r.status)) {
        failed.current.delete(uid);
        setUnsaved(failed.current.size);
        return flash("error", r.error);
      }
      const tries = before?.tries ?? 0;
      const entry: { annotation: Record<string, unknown>; tries: number; timer?: ReturnType<typeof setTimeout> } = { annotation, tries: tries + 1 };
      if (tries < RETRY.length) entry.timer = setTimeout(() => void save(annotation), RETRY[tries] * 1000);
      failed.current.set(uid, entry);
      setUnsaved(failed.current.size);
    },
    [flash, remember, send],
  );
  const retrySaves = useCallback(async () => {
    const list = Array.from(failed.current.values());
    for (const x of list) x.tries = 0;
    await Promise.all(list.map((x) => save(x.annotation)));
  }, [save]);

  const persist = useCallback(
    (annotation: Record<string, unknown>) => {
      const tool = (annotation.metadata as { toolName?: string } | undefined)?.toolName;
      if (!tool || !(tool in ANNOTATION_TOOLS)) return;
      const uid = String(annotation.annotationUID);
      clearTimeout(saveTimers.current.get(uid)?.timer);
      const run = async () => {
        clearTimeout(saveTimers.current.get(uid)?.timer);
        saveTimers.current.delete(uid);
        await save(annotation);
      };
      saveTimers.current.set(uid, { run, timer: setTimeout(() => void run(), 700) });
    },
    [save],
  );

  const forget = useCallback(
    async (annotation: Record<string, unknown>) => {
      const uid = String(annotation.annotationUID);
      clearTimeout(saveTimers.current.get(uid)?.timer);
      saveTimers.current.delete(uid);
      clearTimeout(failed.current.get(uid)?.timer);
      failed.current.delete(uid);
      setUnsaved(failed.current.size);
      const ref = imageRefOf((annotation.metadata as { referencedImageId?: string } | undefined)?.referencedImageId);
      const where = ref ? indexRef.current.get(ref.instanceId) : null;
      if (!where || !savedRef.current.has(uid)) return;
      if (await api(`/api/imaging/dicom/studies/${where.studyId}/annotations?uid=${encodeURIComponent(uid)}`, { method: "DELETE" })) remember(uid, null);
    },
    [api, remember],
  );

  // Avisos de la librería: guardar, actualizar, borrar y poder deshacer.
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
      noteValue(a);
      persist(a);
    };
    const onModified = (evt: Event) => {
      const { annotation: a, changeType } = (evt as CustomEvent).detail ?? {};
      if (!a) return;
      noteValue(a);
      if (restoring.current.has(a.annotationUID) || changeType === C.StatsUpdated || changeType === C.InitialSetup) return;
      if (!savedRef.current.has(a.annotationUID) && !failed.current.has(a.annotationUID) && changeType !== C.LabelChange) return;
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
  }, [ready, portal, persist, forget, noteValue]);

  const undo = useCallback(() => {
    const lib = cs.current;
    const last = undoStack.current.pop();
    if (!lib || !last) return flash("ok", "No hay nada que deshacer.");
    const uid = String(last.annotation.annotationUID);
    const item = savedRef.current.get(uid);
    if (item && !item.canEdit) return flash("error", "Esa medida es de otra persona.");
    undoing.current = true;
    try {
      if (last.type === "add") lib.tools.annotation.state.removeAnnotation(uid);
      else {
        const meta = last.annotation.metadata as { FrameOfReferenceUID?: string };
        lib.tools.annotation.state.addAnnotation(last.annotation as never, (meta.FrameOfReferenceUID ?? cellEls.current[now.current.active]) as never);
        persist(last.annotation);
      }
    } finally {
      undoing.current = false;
    }
    lib.core.getRenderingEngine(ENGINE_ID)?.render();
  }, [flash, persist]);

  // ── Acciones sobre la imagen elegida ──────────────────────────────────────────────────────────────────────
  const setVoi = useCallback(
    (ww: number, wc: number) => {
      const vp = viewport(active);
      if (!vp) return;
      vp.setProperties({ voiRange: { lower: wc - ww / 2, upper: wc + ww / 2 } });
      vp.render();
      refreshInfo(active);
    },
    [active, refreshInfo, viewport],
  );
  const act = useCallback(
    (what: "start" | "fit" | "auto" | "invert" | "rotate" | "flip") => {
      const vp = viewport(active);
      if (!vp) return;
      const pres = vp.getViewPresentation() as { rotation?: number; flipHorizontal?: boolean };
      if (what === "auto") {
        const base = baseVoi.current[active];
        vp.resetProperties();
        if (base) vp.setProperties({ voiRange: { lower: base.wc - base.ww / 2, upper: base.wc + base.ww / 2 } });
      } else if (what === "start") {
        vp.resetProperties();
        vp.setViewPresentation({ rotation: 0, flipHorizontal: false, flipVertical: false } as never);
        vp.resetCamera();
      } else if (what === "fit") {
        vp.resetCamera();
        vp.setViewPresentation({ rotation: pres.rotation ?? 0, flipHorizontal: pres.flipHorizontal ?? false } as never);
      } else if (what === "invert") vp.setProperties({ invert: !vp.getProperties().invert });
      else if (what === "rotate") vp.setViewPresentation({ ...pres, rotation: ((pres.rotation ?? 0) + 90) % 360 } as never);
      else vp.setViewPresentation({ ...pres, flipHorizontal: !pres.flipHorizontal } as never);
      vp.render();
      refreshInfo(active);
    },
    [active, refreshInfo, viewport],
  );

  const currentRef = useCallback(() => {
    const vp = viewport(active);
    const ref = vp ? imageRefOf(vp.getImageIds()[vp.getCurrentImageIdIndex()]) : null;
    const where = ref ? instanceIndex.get(ref.instanceId) : null;
    return ref && where ? { ...ref, ...where } : null;
  }, [active, viewport, instanceIndex]);

  const toggleKey = useCallback(async () => {
    const cur = currentRef();
    if (!cur || portal) return;
    if (cur.studyId !== study.id) return flash("error", "Eso se marca abriendo el otro estudio.");
    const r = await api<{ marked: boolean }>(`/api/imaging/dicom/studies/${study.id}/key-images`, { json: { seriesId: cur.seriesId, instanceId: cur.instanceId, frame: cur.frame } });
    if (!r) return;
    const list = await api<{ items: KeyImage[] }>(`/api/imaging/dicom/studies/${study.id}/key-images`);
    if (list) setKeyImages(list.items);
    flash("ok", r.marked ? "Marcada como importante. La encuentras en «Lectura»." : "Ya no está marcada.");
  }, [api, currentRef, flash, portal, study.id]);

  /** Lleva la casilla activa a una imagen (de una medida o de una imagen importante). */
  const jumpTo = useCallback(
    async (instanceId: string, frame: number) => {
      const where = instanceIndex.get(instanceId);
      const s = where ? studies.find((st) => st.id === where.studyId)?.series.find((x) => x.id === where.seriesId) : null;
      if (!where || !s) return;
      const target = imageIdFor(fileBase, { instanceId, frame }, where.frames);
      const index = idsOf(s).indexOf(target);
      const shown = viewport(active)?.getImageIds().indexOf(target) ?? -1;
      if (shown >= 0) return void viewport(active)?.setImageIdIndex(shown);
      setCells((c) => c.map((x, n) => (n === active ? { studyId: where.studyId, seriesId: s.id, start: Math.max(0, index) } : x)));
    },
    [active, fileBase, idsOf, instanceIndex, studies, viewport],
  );

  // Reproducir una serie (ecografías, sobre todo).
  useEffect(() => {
    const lib = cs.current;
    const el = cine ? cellEls.current[cine.cell] : null;
    if (!lib || !el || !cine || ready !== "ready" || planes) return;
    lib.tools.utilities.cine.playClip(el, { framesPerSecond: cine.fps, loop: true });
    return () => {
      try {
        lib.tools.utilities.cine.stopClip(el);
      } catch {
        /* la casilla ya se cerró */
      }
    };
  }, [cine, ready, planes]);

  // ── Comparar ────────────────────────────────────────────────────────────────────────────────────
  const showCells = useCallback(
    (n: number) => {
      // Las casillas nuevas parten con lo que todavía no se está viendo.
      setCells((c) => {
        const seen = new Set(c.slice(0, layout).map((x) => x.seriesId));
        const rest = studies.flatMap((st) => st.series.filter((s) => !seen.has(s.id)).map((s): Cell => ({ studyId: st.id, seriesId: s.id })));
        return c.map((x, i) => (i < layout || i >= n ? x : rest.shift() ?? { ...c[0], start: undefined }));
      });
      setLayout(n);
      setActive((a) => Math.min(a, n - 1));
    },
    [layout, studies],
  );
  const openCompare = useCallback(async () => {
    setMore(false);
    setRow((r) => (r === "compare" ? null : "compare"));
    if (priors) return;
    const r = await api<{ items: Prior[] }>(`/api/imaging/dicom/studies/${study.id}/prior`);
    setPriors(r?.items ?? []);
  }, [api, priors, study.id]);
  const compareWith = useCallback(
    async (p: Prior) => {
      let other = studies.find((s) => s.id === p.id);
      if (!other) {
        const r = await api<{ study: ViewerStudy }>(`/api/imaging/dicom/studies/${p.id}`);
        if (!r) return;
        if (!r.study.series.length) return flash("error", "Ese estudio no tiene imágenes.");
        other = r.study;
        setStudies((s) => [...s, other!]);
        setThumbs((t) => ({ ...t, ...Object.fromEntries(other!.series.flatMap((s) => (s.thumb ? [[s.id, s.thumb]] : []))) }));
      }
      const cur = seriesOf(cells[0]);
      const match = other.series.find((s) => s.modality === cur?.modality && (s.description ?? "") === (cur?.description ?? "")) ?? other.series.find((s) => s.modality === cur?.modality) ?? other.series[0];
      setCells((c) => c.map((x, n) => (n === 1 ? { studyId: other!.id, seriesId: match.id } : x)));
      if (layout < 2) setLayout(2);
      setTogether(p.sameType);
      setTimeout(() => void loadStudyExtras(other!.id), 300);
    },
    [api, cells, flash, layout, loadStudyExtras, seriesOf, studies],
  );

  // ── Tres planos ──────────────────────────────────────────────────────────────────────────────────
  const startPlanes = useCallback(async () => {
    const lib = cs.current;
    const cell = cells[active];
    const s = seriesOf(cell);
    setMore(false);
    if (!lib || !s) return;
    const ids = idsOf(s);
    setCine(null);
    setPlanesState({ status: "loading", done: 0, total: ids.length, message: "" });
    let done = 0;
    try {
      // Para armar los planos hacen falta la posición y el tamaño de todos los cortes: se leen antes.
      await Promise.all(
        ids.map((id) =>
          lib.core.imageLoader.loadAndCacheImage(id).then(() => {
            done++;
            if (done % 5 === 0 || done === ids.length) setPlanesState((m) => ({ ...m, done }));
          }),
        ),
      );
    } catch {
      return setPlanesState({ status: "error", done, total: ids.length, message: "No se pudieron descargar todos los cortes. Revisa tu internet y prueba de nuevo." });
    }
    const fit = volumeSuitability(
      ids.map((id) => {
        const plane = lib.core.metaData.get("imagePlaneModule", id) as { rows?: number; columns?: number; imageOrientationPatient?: number[]; imagePositionPatient?: number[] } | undefined;
        const general = lib.core.metaData.get("generalSeriesModule", id) as { modality?: string } | undefined;
        return { rows: plane?.rows ?? null, columns: plane?.columns ?? null, orientation: plane?.imageOrientationPatient ?? null, position: plane?.imagePositionPatient ?? null, modality: general?.modality ?? s.modality };
      }),
    );
    if (!fit.ok) return setPlanesState({ status: "error", done, total: ids.length, message: fit.reason });
    setPlanesState((m) => ({ ...m, status: "ready" }));
    setRow(null);
    setPlanes({ studyId: cell.studyId, seriesId: s.id });
  }, [active, cells, idsOf, seriesOf]);
  const exitPlanes = useCallback(() => {
    setPlanes(null);
    setPlanesState({ status: "idle", done: 0, total: 0, message: "" });
    setTool("Pan");
    // Vuelve a la imagen en la que estaba.
    setCells((c) => c.map((x, i) => ({ ...x, start: lastIndex.current[i] ?? x.start })));
  }, []);

  useEffect(() => {
    const lib = cs.current;
    const s = planes ? studies.find((x) => x.id === planes.studyId)?.series.find((x) => x.id === planes.seriesId) : null;
    if (ready !== "ready" || !lib || !s) return;
    const { core, tools } = lib;
    const engine = core.getRenderingEngine(ENGINE_ID)!;
    let cancelled = false;
    for (const i of CELLS) disableCell(i);
    tools.ToolGroupManager.destroyToolGroup(STACK_GROUP);
    const axes = [core.Enums.OrientationAxis.AXIAL, core.Enums.OrientationAxis.SAGITTAL, core.Enums.OrientationAxis.CORONAL];
    engine.setViewports(axes.map((orientation, i) => ({ viewportId: mprId(i), type: core.Enums.ViewportType.ORTHOGRAPHIC, element: mprEls.current[i]!, defaultOptions: { orientation, background: [0, 0, 0] as Types.Point3 } })));
    for (const el of mprEls.current) if (el) el.oncontextmenu = (e) => e.preventDefault();
    tools.ToolGroupManager.destroyToolGroup(MPR_GROUP);
    const group = tools.ToolGroupManager.createToolGroup(MPR_GROUP)!;
    const names = TOOL_CLASS(tools);
    for (const k of ["WindowLevel", "Pan", "Zoom", "Crosshairs"] as const) group.addTool(names[k].toolName);
    group.addTool(tools.StackScrollTool.toolName);
    for (let i = 0; i < 3; i++) group.addViewport(mprId(i), ENGINE_ID);
    const volumeId = `cornerstoneStreamingImageVolume:zs-${s.id}`;
    void (async () => {
      try {
        const volume = await core.volumeLoader.createAndCacheVolume(volumeId, { imageIds: idsOf(s) });
        (volume as { load?: () => void }).load?.();
        if (cancelled) return;
        await core.setVolumesForViewports(engine, [{ volumeId }], [0, 1, 2].map(mprId));
        setTool("Crosshairs");
        bindTools(MPR_GROUP, "Crosshairs");
        engine.renderViewports([0, 1, 2].map(mprId));
      } catch (e) {
        console.error("[imágenes] tres planos", e);
        if (!cancelled) setPlanesState({ status: "error", done: 0, total: 0, message: "No se pudieron armar los tres planos con esta serie." });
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
  }, [planes, ready, studies, idsOf, bindTools, disableCell]);

  // ── Descargar y compartir ────────────────────────────────────────────────────────────────────────────────
  const giveFile = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const downloadImage = useCallback(
    async (withMeasures: boolean) => {
      setMore(false);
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
      const svg = withMeasures ? el.querySelector("svg") : null;
      if (svg) {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
        try {
          await img.decode();
          ctx.drawImage(img, 0, 0, out.width, out.height);
        } catch {
          return flash("error", "No se pudieron agregar las medidas. Descárgala sin ellas.");
        }
      }
      // No lleva el nombre ni otros datos del paciente: están en la pantalla, no en la imagen.
      out.toBlob((blob) => (blob ? giveFile(blob, `imagen-${(infos[active]?.index ?? 0) + 1}.jpg`) : flash("error", "No se pudo descargar la imagen.")), "image/jpeg", 0.94);
    },
    [active, flash, infos, viewport],
  );
  const downloadOriginal = useCallback(async () => {
    setMore(false);
    const cur = currentRef();
    if (!cur) return;
    try {
      const res = await fetch(`/api/imaging/dicom/instances/${cur.instanceId}/anonymized`, { cache: "no-store" });
      if (!res.ok) return flash("error", (await res.json().catch(() => null))?.error ?? "No se pudo descargar.");
      giveFile(await res.blob(), "imagen-sin-datos.dcm");
      flash("ok", res.headers.get("X-Zs-Burned-In") === "1" ? "Descargada. Ojo: trae datos escritos sobre la imagen que no se pueden borrar." : "Descargada sin datos del paciente.");
    } catch {
      flash("error", "Sin conexión. Revisa tu internet.");
    }
  }, [currentRef, flash]);
  const setShared = useCallback(
    async (shared: boolean) => {
      const r = await api<{ sharedAt: string | null; sharedBy: string | null }>(`/api/imaging/dicom/studies/${study.id}/share`, { json: { shared } });
      if (!r) return;
      setShare({ sharedAt: r.sharedAt, sharedBy: r.sharedBy });
      flash("ok", shared ? "El paciente ya lo ve en su portal, en Documentos." : "El paciente ya no lo ve en su portal.");
    },
    [api, flash, study.id],
  );

  // ── Pantalla completa, cerrar y teclado ──────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  }, []);

  const writing = Boolean(draft?.trim());
  const requestClose = useCallback(async () => {
    if (writing) return setClosing("reading");
    await Promise.all(Array.from(saveTimers.current.values()).map((x) => x.run()));
    if (failed.current.size) return setClosing("measures");
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    onClose();
  }, [onClose, writing]);
  useEffect(() => {
    if (!writing && !unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [writing, unsaved]);

  const choose = useCallback((t: Tool) => {
    if (t in ANNOTATION_TOOLS) lastMeasure.current = t as AnnotationToolName;
    setTool(t);
    setRow(t === "Pan" ? null : t === "Zoom" ? "zoom" : t === "WindowLevel" ? "contrast" : "measure");
    setMore(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ask || closing) return;
      const target = e.target as HTMLElement | null;
      if (target && /textarea|select/i.test(target.tagName)) return;
      if (target instanceof HTMLInputElement && target.type !== "range") return;
      const vp = planes ? null : viewport(active);
      const k = e.key.toLowerCase();
      if (e.key === "Escape") {
        e.stopPropagation();
        if (help) setHelp(false);
        else if (removing) setRemoving(null);
        else if (more) setMore(false);
        else if (planes) exitPlanes();
        else if (!document.fullscreenElement) void requestClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === "z" && !portal) {
        e.preventDefault();
        return undo();
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (target instanceof HTMLInputElement) return; // las flechas mueven el deslizador
      if ((e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft") && vp) {
        e.preventDefault();
        return vp.scroll(e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1);
      }
      if (e.key === " " && !planes && (infos[active]?.total ?? 0) > 1) {
        if (target?.closest("button")) return;
        e.preventDefault();
        return setCine((c) => (c ? null : { cell: active, fps: SPEEDS[1].fps }));
      }
      if (e.key === "?") return setHelp((h) => !h);
      if (e.key === "+" || e.key === "=") return zoomBy(active, 1.25);
      if (e.key === "-") return zoomBy(active, 0.8);
      if (k === "f") return toggleFullscreen();
      if (k === "r") return act("start");
      if (k === "i") return act("invert");
      const tools: Record<string, Tool> = { p: "Pan", z: "Zoom", w: "WindowLevel", ...(portal || planes ? {} : { l: "Length", a: "Angle", c: "CobbAngle", e: "EllipticalROI", t: "ArrowAnnotate", b: "Eraser" }) } as Record<string, Tool>;
      if (tools[k]) return choose(tools[k]);
      if (k === "k" && !portal && !planes) void toggleKey();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, active, ask, choose, closing, exitPlanes, help, infos, more, planes, portal, removing, requestClose, toggleFullscreen, toggleKey, undo, viewport, zoomBy]);

  // Al cerrar se apaga todo, al final, cuando ya nadie lo usa.
  useEffect(() => {
    const timers = saveTimers.current;
    const cellsOn = enabled.current;
    return () => {
      const lib = cs.current;
      if (!lib) return;
      for (const x of Array.from(timers.values())) void x.run();
      for (const off of Array.from(cellsOn.values())) off();
      cellsOn.clear();
      for (const id of Object.values(SYNC)) lib.tools.SynchronizerManager.destroySynchronizer(id);
      lib.tools.ToolGroupManager.destroyToolGroup(STACK_GROUP);
      lib.tools.ToolGroupManager.destroyToolGroup(MPR_GROUP);
      lib.core.getRenderingEngine(ENGINE_ID)?.destroy();
      lib.tools.annotation.state.removeAllAnnotations();
      forgetImages();
      cs.current = null;
    };
  }, []);

  // ── Interfaz ───────────────────────────────────────────────────────────────────────────────────
  const activeSeries = seriesOf(cells[active]);
  const info = infos[active];
  const scanner = isScanner(activeSeries?.modality);
  const base = baseVoi.current[active];
  const direction = info.invert ? -1 : 1;
  const contrast = base && info.ww > 0 ? -50 * Math.log2(info.ww / base.ww) : 0;
  const brightness = base ? (direction * (base.wc - info.wc) * 100) / base.ww : 0;
  const setLight = (c: number, b: number) => base && setVoi(base.ww * 2 ** (-c / 50), base.wc - (direction * b * base.ww) / 100);
  const type = studyTypeName(study.modalities);
  const title = studyTitle(study.description, study.modalities);
  const about = [type, title === type ? null : title, dateCl(study.studyDate)].filter(Boolean).join(" · ");
  const measuring = tool in ANNOTATION_TOOLS || tool === "Eraser";
  const strangeName = !portal && study.matchScore != null && study.matchScore < 90 && study.dicomPatient?.name ? study.dicomPatient.name.replace(/\^+/g, " ").trim() : null;
  const studyLabel = (id: string) => (id === study.id ? "Este estudio" : dateCl(studies.find((x) => x.id === id)?.studyDate));
  const strip: StripItem[] = studies.flatMap((st) =>
    st.series.map((s) => ({
      key: `${st.id}:${s.id}`,
      thumb: thumbs[s.id] ?? null,
      title: s.description?.trim() || modalityName(s.modality),
      detail: imagesText(imagesIn(s)),
      on: cells[active]?.seriesId === s.id,
      group: studies.length > 1 ? studyLabel(st.id) : null,
    })),
  );
  const here = currentRef();
  const isKey = Boolean(here && keyImages.some((k) => k.instanceId === here.instanceId && k.frame === here.frame));
  const canReport = !portal && Boolean(study.imagingId && study.patientId);
  const hasMeasuresHere = Boolean(here && saved.some((a) => a.ref.instanceId === here.instanceId && a.ref.frame === here.frame));
  const pick = (key: string) => {
    const [studyId, seriesId] = key.split(":");
    if (planes) exitPlanes();
    setCine(null);
    setCells((c) => c.map((x, n) => (n === active ? { studyId, seriesId } : x)));
  };

  const mainTools = (
    <>
      <MainButton icon={Hand} label="Mover" on={tool === "Pan"} onClick={() => choose("Pan")} />
      <span className={portal ? "contents" : "hidden md:contents"}>
        <MainButton icon={ZoomIn} label="Acercar" on={tool === "Zoom"} onClick={() => choose("Zoom")} />
      </span>
      <MainButton icon={SunMedium} label="Contraste" on={tool === "WindowLevel"} onClick={() => choose("WindowLevel")} />
      {!portal && !planes ? (
        <>
          <MainButton icon={Ruler} label="Medir" on={measuring} onClick={() => choose(lastMeasure.current)} />
          <span className="hidden md:contents">
            <MainButton icon={Move3d} label="Comparar" on={row === "compare"} expanded={row === "compare"} onClick={() => void openCompare()} />
          </span>
        </>
      ) : null}
    </>
  );
  const sideTools = (
    <>
      {canReport ? <MainButton icon={FileText} label="Lectura" on={reading} expanded={reading} dot={!reading && Boolean(study.reportUrl)} onClick={() => setReading((v) => !v)} /> : null}
      <MainButton icon={Ellipsis} label="Más" on={more} expanded={more} onClick={() => setMore((v) => !v)} />
    </>
  );

  return createPortal(
    <div ref={root} className="fixed inset-0 z-[9400] flex flex-col bg-[#05090b] font-sans text-white" role="dialog" aria-modal="true" aria-label={`Imágenes: ${title}`}>
      <header className="flex items-center gap-2 border-b border-white/10 px-3 py-1.5 md:gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold md:text-base">{portal ? title : privacy ? "Paciente oculto" : study.patientName}</p>
          <p className="truncate text-xs text-white/65">{portal ? dateCl(study.studyDate) : about}</p>
        </div>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Herramientas">
          {mainTools}
        </nav>
        <div className="flex flex-1 items-center justify-end gap-1">
          <div className="hidden items-center gap-1 md:flex">{sideTools}</div>
          <button type="button" onClick={() => void requestClose()} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white/85 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]" aria-label="Cerrar las imágenes">
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>
      </header>
      {strangeName ? (
        <p className="bg-[#ffd666] px-3 py-1.5 text-center text-xs font-medium text-[#3b2a00]">Ojo: el archivo venía a nombre de «{strangeName}». Confirma que sea de esta persona.</p>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {strip.length > 1 ? (
          <aside className="order-2 shrink-0 border-t border-white/10 md:order-none md:flex md:w-44 md:flex-col md:border-r md:border-t-0">
            <SeriesStrip items={strip} onPick={pick} />
          </aside>
        ) : null}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Opciones de lo elegido: arriba en el computador, junto al pulgar en el celular. */}
          {row || planes ? (
            <div className="order-2 flex items-center gap-2 overflow-x-auto border-t border-white/10 px-3 py-2 md:order-none md:flex-wrap md:justify-center md:border-b md:border-t-0">
              {planes ? (
                <>
                  <Option icon={Move3d} label="Mover las líneas" on={tool === "Crosshairs"} onClick={() => setTool("Crosshairs")} />
                  <span className="text-xs text-white/70">Arrastra las líneas de colores: los tres planos se mueven juntos.</span>
                  <Option icon={X} label="Salir de 3 planos" onClick={exitPlanes} />
                </>
              ) : row === "zoom" ? (
                <>
                  <Option icon={Minus} label="Alejar" onClick={() => zoomBy(active, 0.8)} />
                  <span className="w-14 text-center text-sm tabular-nums">{Math.round(info.zoom * 100)} %</span>
                  <Option icon={Plus} label="Acercar" onClick={() => zoomBy(active, 1.25)} />
                  <Option icon={Maximize} label="Ver completa" onClick={() => act("fit")} />
                </>
              ) : row === "contrast" ? (
                <>
                  <Slider label="Brillo" value={brightness} onChange={(v) => setLight(contrast, v)} />
                  <Slider label="Contraste" value={contrast} onChange={(v) => setLight(v, brightness)} />
                  <Option icon={RotateCcw} label="Automático" onClick={() => act("auto")} />
                  <Option icon={Contrast} label="Invertir" on={info.invert} onClick={() => act("invert")} />
                  {scanner ? PRESETS.map((p) => <Option key={p.label} label={p.label} on={Math.round(info.ww) === p.ww && Math.round(info.wc) === p.wc} onClick={() => setVoi(p.ww, p.wc)} />) : null}
                </>
              ) : row === "measure" ? (
                <>
                  {MEASURES.filter((m) => !m.scanner || scanner).map((m) => {
                    const area = isArea(m.tool);
                    const on = area ? isArea(tool) : tool === m.tool;
                    return (
                      <Fragment key={m.tool}>
                        <Option icon={m.icon} label={m.label} on={on} onClick={() => (area && on ? undefined : choose(m.tool))} />
                        {area && on ? AREAS.map((a) => <Option key={a.tool} mini icon={a.icon} label={a.label} on={tool === a.tool} onClick={() => choose(a.tool)} />) : null}
                      </Fragment>
                    );
                  })}
                  <span className="h-6 w-px shrink-0 bg-white/20" aria-hidden />
                  <Option icon={Eraser} label="Borrar" on={tool === "Eraser"} onClick={() => choose("Eraser")} title="Toca la medida que quieres borrar" />
                  <Option icon={Undo2} label="Deshacer" onClick={undo} />
                </>
              ) : (
                <>
                  {priors === null ? <span className="text-sm text-white/70">Buscando otros estudios…</span> : null}
                  {priors?.length === 0 ? <span className="text-sm text-white/75">Esta persona no tiene otros estudios guardados.</span> : null}
                  {priors?.map((p) => (
                    <Option key={p.id} label={`${studyTypeName(p.modalities)} · ${dateCl(p.studyDate)}`} on={cells.slice(0, layout).some((c) => c.studyId === p.id)} onClick={() => void compareWith(p)} title={p.description ?? undefined} />
                  ))}
                  <span className="h-6 w-px shrink-0 bg-white/20" aria-hidden />
                  {[1, 2, 4].map((n) => (
                    <Option key={n} label={n === 1 ? "1 imagen" : `${n} a la vez`} on={layout === n} onClick={() => showCells(n)} />
                  ))}
                  {layout > 1 ? <Option icon={Hand} label="Mover juntas" on={together} onClick={() => setTogether((v) => !v)} /> : null}
                </>
              )}
            </div>
          ) : null}
          {row === "measure" && info.scale && info.scale.level !== "real" ? <p className="order-2 bg-white/5 px-3 py-1 text-center text-xs text-[#ffd666] md:order-none">{info.scale.help}</p> : null}

          <div ref={stage} className="relative min-h-0 flex-1">
            <div className={`absolute inset-0 grid gap-px bg-white/15 ${layout === 1 ? "grid-cols-1" : layout === 2 ? "grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1" : "grid-cols-2 grid-rows-2"} ${planes ? "invisible" : ""}`}>
              {CELLS.map((i) => {
                const s = seriesOf(cells[i]);
                const x = infos[i];
                const load = loads[i];
                const playing = cine?.cell === i;
                return (
                  <div key={i} className={`relative min-h-0 min-w-0 overflow-hidden bg-black ${i < layout ? "" : "hidden"} ${layout > 1 && i === active ? "outline outline-2 -outline-offset-2 outline-[#50C9D5]" : ""}`}>
                    <div
                      ref={(el) => {
                        cellEls.current[i] = el;
                      }}
                      className="absolute inset-0 touch-none"
                    />
                    {load.state === "loading" || load.state === "idle" ? (
                      <div className="absolute inset-0 grid place-items-center bg-black" role="status">
                        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura en base64 mientras llega la imagen */}
                        {s && thumbs[s.id] ? <img src={thumbs[s.id]} alt="" className="absolute inset-0 h-full w-full object-contain opacity-35 blur-[2px]" /> : null}
                        <div className="relative w-48 text-center text-sm">
                          <p className="flex items-center justify-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abriendo la imagen{load.percent != null ? ` · ${load.percent} %` : "…"}
                          </p>
                          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/20">
                            <span className="block h-full rounded-full bg-[#50C9D5] transition-[width]" style={{ width: `${load.percent ?? 8}%` }} />
                          </span>
                        </div>
                      </div>
                    ) : null}
                    {load.state === "error" ? (
                      <div className="absolute inset-0 grid place-items-center bg-black px-6 text-center" role="alert">
                        <div className="max-w-sm">
                          <p className="text-sm text-white/90">{load.message}</p>
                          <button type="button" onClick={() => void loadCell(i)} className="mt-3 inline-flex h-11 items-center rounded-full bg-[#50C9D5] px-5 text-sm font-semibold text-[#0d1b2a]">
                            Reintentar
                          </button>
                        </div>
                      </div>
                    ) : null}
                    <div className="pointer-events-none absolute left-3 top-2 max-w-[80%] text-xs leading-5 text-white/90 [text-shadow:0_1px_3px_#000]">
                      {studies.length > 1 ? <p className="font-semibold text-[#8fe3ea]">{studyLabel(cells[i].studyId)}</p> : null}
                      {s?.description && (layout > 1 || strip.length > 1) ? <p className="truncate">{s.description}</p> : null}
                    </div>
                    {load.state === "ok" ? (
                      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/90 to-transparent px-2 pb-1 pt-5 text-xs text-white/90">
                        {x.total > 1 ? (
                          <>
                            <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/15" aria-label={playing ? "Pausar" : "Reproducir"} onClick={() => setCine(playing ? null : { cell: i, fps: cine?.fps ?? SPEEDS[1].fps })}>
                              {playing ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}
                            </button>
                            {playing
                              ? SPEEDS.map((v) => (
                                  <button key={v.fps} type="button" onClick={() => setCine({ cell: i, fps: v.fps })} aria-pressed={cine?.fps === v.fps} className={`h-8 shrink-0 rounded-full px-2.5 ${cine?.fps === v.fps ? "bg-white text-black" : "hover:bg-white/15"}`}>
                                    {v.label}
                                  </button>
                                ))
                              : null}
                            <button type="button" className="hidden h-10 w-8 shrink-0 place-items-center rounded-full hover:bg-white/15 sm:grid" aria-label="Imagen anterior" onClick={() => viewport(i)?.scroll(-1)}>
                              <ChevronLeft className="h-5 w-5" aria-hidden />
                            </button>
                            <input type="range" min={0} max={x.total - 1} value={x.index} onChange={(e) => void viewport(i)?.setImageIdIndex(Number(e.target.value))} className="h-10 min-w-0 flex-1 accent-[#50C9D5]" aria-label="Pasar las imágenes" />
                            <button type="button" className="hidden h-10 w-8 shrink-0 place-items-center rounded-full hover:bg-white/15 sm:grid" aria-label="Imagen siguiente" onClick={() => viewport(i)?.scroll(1)}>
                              <ChevronRight className="h-5 w-5" aria-hidden />
                            </button>
                            <span className="shrink-0 tabular-nums">
                              {x.index + 1} de {x.total}
                            </span>
                          </>
                        ) : null}
                        {!portal && x.scale ? (
                          <span className={`ml-auto shrink-0 py-2 pl-1 ${x.scale.level === "real" ? "text-white/70" : "text-[#ffd666]"} ${layout > 1 ? "hidden lg:inline" : ""}`} title={x.scale.help}>
                            {x.scale.label}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className={`absolute inset-0 grid grid-cols-1 grid-rows-3 gap-px bg-white/15 md:grid-cols-3 md:grid-rows-1 ${planes ? "" : "invisible"}`} aria-hidden={!planes}>
              {["Axial (desde abajo)", "Sagital (de lado)", "Coronal (de frente)"].map((label, i) => (
                <div key={label} className="relative overflow-hidden bg-black">
                  <div
                    ref={(el) => {
                      mprEls.current[i] = el;
                    }}
                    className="absolute inset-0 touch-none"
                  />
                  <p className="pointer-events-none absolute left-3 top-2 text-xs font-semibold text-[#8fe3ea] [text-shadow:0_1px_3px_#000]">{label}</p>
                </div>
              ))}
            </div>

            {ready !== "ready" ? (
              <div className="absolute inset-0 grid place-items-center bg-black px-6 text-center text-sm">
                {ready === "loading" ? (
                  <p className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Preparando el visor…
                  </p>
                ) : (
                  <div role="alert">
                    <p>No se pudo abrir el visor. Revisa tu internet y prueba de nuevo.</p>
                    <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-3 inline-flex h-11 items-center rounded-full bg-[#50C9D5] px-5 font-semibold text-[#0d1b2a]">
                      Reintentar
                    </button>
                  </div>
                )}
              </div>
            ) : null}
            {planesState.status === "loading" ? (
              <div className="absolute inset-x-4 top-4 z-10 mx-auto max-w-xs rounded-2xl bg-white p-4 text-sm text-[#0d1b2a] shadow-2xl" role="status">
                <p className="font-semibold">Armando los tres planos…</p>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-black/10">
                  <span className="block h-full bg-[#1b8590]" style={{ width: `${planesState.total ? (planesState.done / planesState.total) * 100 : 0}%` }} />
                </span>
                <p className="mt-1 text-xs text-[#4a5b68]">
                  {planesState.done} de {planesState.total} imágenes
                </p>
              </div>
            ) : null}
            {planesState.status === "error" ? <Question title="Esta serie no se puede ver en 3 planos" text={planesState.message} actions={[{ label: "Entendido", onClick: exitPlanes }]} /> : null}

            {unsaved && !portal ? (
              <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-[#ffd666] py-1 pl-4 pr-1 text-sm font-medium text-[#3b2a00] shadow-xl" role="alert">
                {unsaved === 1 ? "1 medida sin guardar" : `${unsaved} medidas sin guardar`}
                <button type="button" onClick={() => void retrySaves()} className="h-9 rounded-full bg-[#3b2a00] px-3 text-white">
                  Reintentar
                </button>
              </div>
            ) : null}
            {notice ? (
              <p role="status" className={`absolute bottom-14 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2 rounded-full px-4 py-2 text-center text-sm font-medium shadow-xl ${notice.tone === "ok" ? "bg-white text-[#0d1b2a]" : "bg-[#b91c1c] text-white"}`}>
                {notice.text}
              </p>
            ) : null}
          </div>
        </div>

        {reading && canReport ? (
          <aside className={`absolute inset-x-0 bottom-0 z-20 h-[64%] rounded-t-3xl border-t border-white/15 bg-[#10181d] shadow-2xl md:static md:h-auto md:shrink-0 md:rounded-none md:border-l md:border-t-0 md:shadow-none ${report ? "md:w-[min(52vw,760px)]" : "md:w-[360px]"}`} aria-label="Lectura">
            <ReadingPanel
              patientId={study.patientId!}
              imagingId={study.imagingId!}
              reportUrl={study.reportUrl ?? null}
              about={about}
              measures={saved.map((a) => ({ uid: a.uid, name: ANNOTATION_TOOLS[a.toolName], value: values[a.uid] ?? "", note: a.data?.text || a.data?.label || "", author: `${a.authorName}${studies.length > 1 ? ` · ${studyLabel(instanceIndex.get(a.ref.instanceId)?.studyId ?? "")}` : ""}` }))}
              keys={keyImages.map((k) => {
                const s = study.series.find((x) => x.id === k.seriesId);
                const position = s ? idsOf(s).indexOf(imageIdFor(fileBase, { instanceId: k.instanceId, frame: k.frame }, instanceIndex.get(k.instanceId)?.frames ?? 1)) + 1 : 0;
                return { id: k.id, label: `${s?.description?.trim() || modalityName(s?.modality)} · imagen ${position}`, author: k.authorName };
              })}
              draft={draft}
              onDraft={setDraft}
              onSaved={() => {
                flash("ok", "Lectura guardada en la ficha.");
                onChanged?.();
              }}
              onJump={(uid) => {
                const a = savedRef.current.get(uid);
                if (a) void jumpTo(a.ref.instanceId, a.ref.frame);
              }}
              onJumpKey={(id) => {
                const k = keyImages.find((x) => x.id === id);
                if (k) void jumpTo(k.instanceId, k.frame);
              }}
              reportOpen={report}
              onReport={setReport}
              onClose={() => {
                setReading(false);
                setReport(false);
              }}
            />
          </aside>
        ) : null}
      </div>

      <nav className="flex items-stretch gap-1 border-t border-white/10 px-1 pb-[max(.25rem,env(safe-area-inset-bottom))] pt-1 md:hidden" aria-label="Herramientas">
        {mainTools}
        {sideTools}
      </nav>

      {more ? (
        <Sheet title="Más" onClose={() => setMore(false)}>
          {!planes ? (
            <SheetGroup title="Esta imagen">
              {!portal ? (
                <span className="md:hidden">
                  <SheetRow icon={Move3d} label="Comparar con otro estudio" onClick={() => void openCompare()} />
                </span>
              ) : null}
              <SheetRow icon={RotateCw} label="Girar" onClick={() => act("rotate")} />
              <SheetRow icon={FlipHorizontal2} label="Dar vuelta como espejo" onClick={() => act("flip")} />
              <SheetRow icon={RotateCcw} label="Volver al inicio" detail="Deshace el giro, el acercamiento y el contraste" onClick={() => act("start")} />
              {!portal ? <SheetRow icon={Star} label="Imagen importante" detail="Queda a mano en «Lectura»" checked={isKey} onClick={() => void toggleKey()} /> : null}
              {!portal && activeSeries && canUsePlanes(activeSeries.modality, imagesIn(activeSeries)) ? <SheetRow icon={Box} label="Ver en 3 planos" detail="De frente, de lado y desde abajo a la vez" onClick={() => void startPlanes()} /> : null}
            </SheetGroup>
          ) : null}
          {!portal ? (
            <SheetGroup title="Descargar y compartir">
              {!planes ? (
                <>
                  <SheetRow icon={ImageDown} label="Descargar esta imagen" detail="Foto JPG, sin datos del paciente" onClick={() => void downloadImage(false)} />
                  {hasMeasuresHere ? <SheetRow icon={ImageDown} label="Descargar con las medidas" onClick={() => void downloadImage(true)} /> : null}
                  <SheetRow icon={Download} label="Descargar para otro centro" detail="Archivo original, sin datos del paciente" onClick={() => void downloadOriginal()} />
                </>
              ) : null}
              <SheetRow icon={Share2} label="El paciente lo ve en su portal" detail={share?.sharedAt ? `Desde el ${dateCl(share.sharedAt)}${share.sharedBy ? `, por ${share.sharedBy}` : ""}` : study.reportUrl ? "Ve las imágenes y el informe del centro, no tu lectura" : "Solo para mirar. No ve tu lectura ni las medidas"} checked={Boolean(share?.sharedAt)} disabled={!share} onClick={() => void setShared(!share?.sharedAt)} />
            </SheetGroup>
          ) : null}
          {onRemove && !portal ? (
            <SheetGroup title="Corregir">
              <SheetRow
                icon={Trash2}
                label="Quitar de la ficha"
                detail="Si es de otra persona o está repetida"
                onClick={() => {
                  setMore(false);
                  setRemoving("ask");
                }}
              />
            </SheetGroup>
          ) : null}
          <SheetGroup title="Pantalla">
            {!portal ? <SheetRow icon={EyeOff} label="Ocultar el nombre" detail="Para mostrarle la pantalla a otra persona" checked={privacy} onClick={() => setPrivacy((v) => !v)} /> : null}
            <SheetRow icon={Maximize} label="Pantalla completa" checked={fullscreen} onClick={toggleFullscreen} />
            <span className="hidden md:block">
              <SheetRow
                icon={Keyboard}
                label="Atajos de teclado"
                onClick={() => {
                  setMore(false);
                  setHelp(true);
                }}
              />
            </span>
          </SheetGroup>
        </Sheet>
      ) : null}

      {removing && onRemove ? (
        <RemoveSheet
          busy={removing === "busy"}
          onClose={() => setRemoving(null)}
          onPick={(reason) => {
            setRemoving("busy");
            onRemove(reason).catch((e) => {
              setRemoving(null);
              flash("error", e instanceof Error ? e.message : "No se pudo quitar.");
            });
          }}
        />
      ) : null}

      {help ? (
        <Sheet title="Atajos de teclado" onClose={() => setHelp(false)}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 px-2 pb-2 text-sm">
            {(
              [
                ["Rueda o flechas", "Pasar las imágenes"],
                ["Ctrl + rueda, + y −", "Acercar y alejar"],
                ["P · Z · W", "Mover, acercar, contraste"],
                ...(portal
                  ? []
                  : [
                      ["L · A · C · E", "Distancia, ángulo, columna, área"],
                      ["T · B", "Flecha con nota, borrar"],
                      ["Ctrl + Z", "Deshacer"],
                      ["K", "Imagen importante"],
                    ]),
                ["Espacio", "Reproducir o pausar"],
                ["I · R", "Invertir, volver al inicio"],
                ["F · Esc", "Pantalla completa, cerrar"],
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold">{k}</dt>
                <dd className="text-[#33444f]">{v}</dd>
              </div>
            ))}
          </dl>
        </Sheet>
      ) : null}

      {ask ? (
        <TextQuestion
          key={ask.title + ask.initial}
          title={ask.title}
          initial={ask.initial}
          onDone={(t) => {
            ask.resolve(t);
            setAsk(null);
          }}
        />
      ) : null}
      {closing === "reading" ? (
        <Question
          title="Tu lectura no está guardada"
          text="Si cierras ahora, se pierde lo que escribiste."
          actions={[
            {
              label: "Volver a la lectura",
              onClick: () => {
                setClosing(null);
                setReading(true);
              },
            },
            { label: "Cerrar sin guardar", onClick: onClose },
          ]}
        />
      ) : null}
      {closing === "measures" ? (
        <Question
          title="Hay medidas sin guardar"
          text="No se pudieron guardar por la conexión. Si cierras ahora, se pierden."
          actions={[
            {
              label: "Reintentar",
              onClick: () => {
                setClosing(null);
                void retrySaves().then(() => (failed.current.size ? setClosing("measures") : onClose()));
              },
            },
            { label: "Cerrar igual", onClick: onClose },
            { label: "Seguir mirando", onClick: () => setClosing(null) },
          ]}
        />
      ) : null}
    </div>,
    document.body,
  );
}
