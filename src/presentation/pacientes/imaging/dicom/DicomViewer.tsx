"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Contrast, EyeOff, FlipHorizontal2, Hand, Loader2, Move, RotateCw, Ruler, Search, SunMedium, X } from "lucide-react";
import type { Types } from "@cornerstonejs/core";

/**
 * PA18 · Visor DICOM con Cornerstone3D, a pantalla completa dentro de la app. Mínimo: series a la izquierda,
 * cortes con la rueda o las flechas, ventana/nivel, zoom, mover, medir longitud (calibrada con PixelSpacing),
 * preajustes de TC, rotar, voltear, invertir y restablecer. Las imágenes llegan por la ruta autenticada.
 *
 * Mouse: izquierdo = herramienta elegida, central = mover, derecho = zoom, rueda = cortes.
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

type Tool = "WindowLevel" | "Pan" | "Zoom" | "Length";
const PRESETS: Array<{ label: string; ww: number; wc: number }> = [
  { label: "Partes blandas", ww: 400, wc: 40 },
  { label: "Pulmón", ww: 1500, wc: -600 },
  { label: "Hueso", ww: 2000, wc: 300 },
  { label: "Cerebro", ww: 80, wc: 40 },
  { label: "Abdomen", ww: 350, wc: 50 },
];

const ENGINE_ID = "zensya-dicom";
const VIEWPORT_ID = "zensya-dicom-vp";
const TOOLGROUP_ID = "zensya-dicom-tools";

let csReady: Promise<typeof import("@cornerstonejs/tools")> | null = null;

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
      for (const T of [tools.WindowLevelTool, tools.PanTool, tools.ZoomTool, tools.StackScrollTool, tools.LengthTool]) {
        try {
          tools.addTool(T);
        } catch {
          /* ya agregada */
        }
      }
      return tools;
    })();
  }
  return csReady;
}

const imageIdsOf = (s: ViewerSeries) =>
  s.instances.flatMap((i) =>
    i.frames > 1 ? Array.from({ length: i.frames }, (_, f) => `wadouri:${location.origin}/api/imaging/dicom/instances/${i.id}/file?frame=${f}`) : [`wadouri:${location.origin}/api/imaging/dicom/instances/${i.id}/file`],
  );

export default function DicomViewer({ study, onClose }: { study: ViewerStudy; onClose: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<Types.IStackViewport | null>(null);
  const toolsRef = useRef<typeof import("@cornerstonejs/tools") | null>(null);
  const [seriesId, setSeriesId] = useState(study.series[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>("WindowLevel");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [info, setInfo] = useState({ index: 0, total: 0, ww: 0, wc: 0, zoom: 1, spacing: "" });
  const [privacy, setPrivacy] = useState(false);
  const [help, setHelp] = useState(false);
  const series = study.series.find((s) => s.id === seriesId) ?? study.series[0];

  const refreshInfo = useCallback(async () => {
    const vp = viewportRef.current;
    if (!vp) return;
    const core = await import("@cornerstonejs/core");
    const { voiRange } = vp.getProperties();
    const ids = vp.getImageIds();
    const idx = vp.getCurrentImageIdIndex();
    const zoom = typeof vp.getZoom === "function" ? vp.getZoom() : 1;
    let spacing = "";
    const plane = core.metaData.get("imagePlaneModule", ids[idx]) as { rowPixelSpacing?: number; usingDefaultValues?: boolean } | undefined;
    if (!plane || plane.usingDefaultValues || !plane.rowPixelSpacing) spacing = "Sin calibración: se mide en píxeles";
    const ww = voiRange ? voiRange.upper - voiRange.lower : 0;
    const wc = voiRange ? (voiRange.upper + voiRange.lower) / 2 : 0;
    setInfo({ index: idx, total: ids.length, ww: Math.round(ww), wc: Math.round(wc), zoom, spacing });
  }, []);

  // Monta el motor y el grupo de herramientas una vez.
  useEffect(() => {
    let disposed = false;
    let engine: Types.IRenderingEngine | null = null;
    const el = element.current;
    if (!el) return;
    el.oncontextmenu = (e) => e.preventDefault();
    (async () => {
      try {
        const tools = await ensureCornerstone();
        const core = await import("@cornerstonejs/core");
        if (disposed) return;
        toolsRef.current = tools;
        engine = core.getRenderingEngine(ENGINE_ID) ?? new core.RenderingEngine(ENGINE_ID);
        engine.enableElement({ viewportId: VIEWPORT_ID, type: core.Enums.ViewportType.STACK, element: el, defaultOptions: { background: [0, 0, 0] } });
        viewportRef.current = engine.getViewport(VIEWPORT_ID) as Types.IStackViewport;
        tools.ToolGroupManager.destroyToolGroup(TOOLGROUP_ID);
        const group = tools.ToolGroupManager.createToolGroup(TOOLGROUP_ID)!;
        for (const name of [tools.WindowLevelTool.toolName, tools.PanTool.toolName, tools.ZoomTool.toolName, tools.StackScrollTool.toolName, tools.LengthTool.toolName]) group.addTool(name);
        group.addViewport(VIEWPORT_ID, ENGINE_ID);
        const B = tools.Enums.MouseBindings;
        group.setToolActive(tools.WindowLevelTool.toolName, { bindings: [{ mouseButton: B.Primary }] });
        group.setToolActive(tools.PanTool.toolName, { bindings: [{ mouseButton: B.Auxiliary }] });
        group.setToolActive(tools.ZoomTool.toolName, { bindings: [{ mouseButton: B.Secondary }] });
        group.setToolActive(tools.StackScrollTool.toolName, { bindings: [{ mouseButton: B.Wheel }] });
        group.setToolPassive(tools.LengthTool.toolName);
        const update = () => void refreshInfo();
        for (const ev of [core.Enums.Events.STACK_NEW_IMAGE, core.Enums.Events.VOI_MODIFIED, core.Enums.Events.CAMERA_MODIFIED]) el.addEventListener(ev, update);
        setStatus("ready");
      } catch (e) {
        console.error("[dicom] no se pudo iniciar el visor", e);
        if (!disposed) setStatus("error");
      }
    })();
    return () => {
      disposed = true;
      import("@cornerstonejs/tools").then((t) => t.ToolGroupManager.destroyToolGroup(TOOLGROUP_ID)).catch(() => undefined);
      try {
        engine?.disableElement(VIEWPORT_ID);
      } catch {
        /* ya desmontado */
      }
      viewportRef.current = null;
    };
  }, [refreshInfo]);

  // Carga la serie elegida.
  useEffect(() => {
    const vp = viewportRef.current;
    if (status !== "ready" || !vp || !series) return;
    let cancelled = false;
    setStatus("ready");
    const ids = imageIdsOf(series);
    vp.setStack(ids, Math.floor(ids.length / 2))
      .then(() => {
        if (cancelled) return;
        vp.render();
        void refreshInfo();
      })
      .catch((e) => {
        console.error("[dicom] serie", e);
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [series, status, refreshInfo]);

  const chooseTool = useCallback((next: Tool) => {
    const tools = toolsRef.current;
    if (!tools) return;
    const group = tools.ToolGroupManager.getToolGroup(TOOLGROUP_ID);
    if (!group) return;
    const B = tools.Enums.MouseBindings;
    const names: Record<Tool, string> = { WindowLevel: tools.WindowLevelTool.toolName, Pan: tools.PanTool.toolName, Zoom: tools.ZoomTool.toolName, Length: tools.LengthTool.toolName };
    // Libera el botón izquierdo de la herramienta anterior y se lo da a la nueva; las demás quedan en sus botones.
    group.setToolPassive(names[tool], { removeAllBindings: [{ mouseButton: B.Primary }] });
    group.setToolActive(names[next], { bindings: [{ mouseButton: B.Primary }] });
    setTool(next);
  }, [tool]);

  const act = useCallback(
    (what: "reset" | "invert" | "rotate" | "flip" | { ww: number; wc: number }) => {
      const vp = viewportRef.current;
      if (!vp) return;
      if (what === "reset") {
        vp.resetProperties();
        vp.resetCamera();
      } else if (what === "invert") {
        vp.setProperties({ invert: !vp.getProperties().invert });
      } else if (what === "rotate" || what === "flip") {
        const pres = vp.getViewPresentation() as { rotation?: number; flipHorizontal?: boolean };
        vp.setViewPresentation(what === "rotate" ? { ...pres, rotation: ((pres.rotation ?? 0) + 90) % 360 } : { ...pres, flipHorizontal: !pres.flipHorizontal } as never);
      } else {
        vp.setProperties({ voiRange: { lower: what.wc - what.ww / 2, upper: what.wc + what.ww / 2 } });
      }
      vp.render();
      void refreshInfo();
    },
    [refreshInfo],
  );

  // Teclado: flechas = cortes, Esc = cerrar, R = restablecer, I = invertir, ? = ayuda.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /input|textarea|select/i.test(target.tagName)) return;
      const vp = viewportRef.current;
      if (e.key === "Escape") {
        if (help) setHelp(false);
        else onClose();
      } else if ((e.key === "ArrowDown" || e.key === "ArrowRight") && vp) {
        e.preventDefault();
        vp.scroll(1);
      } else if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && vp) {
        e.preventDefault();
        vp.scroll(-1);
      } else if (e.key.toLowerCase() === "r") act("reset");
      else if (e.key.toLowerCase() === "i") act("invert");
      else if (e.key === "?") setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, help, onClose]);

  const btn = (active: boolean) =>
    `inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition ${active ? "bg-white text-black" : "text-white/80 hover:bg-white/10 hover:text-white"}`;
  const isCT = study.modalities.includes("CT") || series?.modality === "CT";

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={`Visor DICOM: ${study.description ?? "estudio"}`}>
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{privacy ? "Paciente oculto" : study.patientName}</p>
          <p className="truncate text-xs text-white/60">
            {study.description ?? "Estudio"} · {study.modalities.join(", ")}
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-1" aria-label="Herramientas">
          <button type="button" className={btn(tool === "WindowLevel")} onClick={() => chooseTool("WindowLevel")} title="Ventana/nivel (arrastrar)">
            <SunMedium className="h-4 w-4" aria-hidden /> Ventana
          </button>
          <button type="button" className={btn(tool === "Pan")} onClick={() => chooseTool("Pan")} title="Mover">
            <Hand className="h-4 w-4" aria-hidden /> Mover
          </button>
          <button type="button" className={btn(tool === "Zoom")} onClick={() => chooseTool("Zoom")} title="Zoom">
            <Search className="h-4 w-4" aria-hidden /> Zoom
          </button>
          <button type="button" className={btn(tool === "Length")} onClick={() => chooseTool("Length")} title="Medir longitud">
            <Ruler className="h-4 w-4" aria-hidden /> Medir
          </button>
          <span className="mx-1 h-6 w-px bg-white/15" aria-hidden />
          {isCT ? (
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
            <Move className="h-4 w-4" aria-hidden /> Restablecer
          </button>
          <button type="button" className={btn(privacy)} onClick={() => setPrivacy((p) => !p)} title="Modo presentación: oculta los datos del paciente">
            <EyeOff className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" className={btn(help)} onClick={() => setHelp((h) => !h)} title="Atajos (?)">
            ?
          </button>
        </nav>
        <button type="button" onClick={onClose} className="ml-2 grid h-9 w-9 place-items-center rounded-lg text-white/80 hover:bg-white/10" aria-label="Cerrar visor (Esc)">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-white/10 p-2" aria-label="Series">
          <ul className="flex flex-col gap-1">
            {study.series.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setSeriesId(s.id)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${s.id === series?.id ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10"}`}
                  aria-current={s.id === series?.id}
                >
                  <span className="block font-semibold">
                    {s.modality ?? "—"} · Serie {s.seriesNumber ?? "—"}
                  </span>
                  <span className="block truncate text-white/60">{s.description || "Sin descripción"}</span>
                  <span className="block text-white/50">{s.instances.reduce((n, i) => n + Math.max(1, i.frames), 0)} imágenes</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="relative min-w-0 flex-1">
          <div ref={element} className="absolute inset-0" />
          {status === "loading" ? (
            <p className="absolute inset-0 grid place-items-center text-sm text-white/70">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abriendo el visor…
              </span>
            </p>
          ) : null}
          {status === "error" ? (
            <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">No se pudo mostrar esta serie. Puede que el formato de compresión no sea compatible.</p>
          ) : null}
          {/* Esquinas: paciente y estudio arriba; corte, ventana y zoom abajo. */}
          <div className="pointer-events-none absolute left-3 top-2 text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
            {!privacy ? <p>{study.patientName}</p> : null}
            <p>{study.studyDate ? new Date(study.studyDate).toLocaleDateString("es-CL", { timeZone: "UTC" }) : ""}</p>
            <p>{series?.description ?? ""}</p>
          </div>
          <div className="pointer-events-none absolute bottom-2 left-3 text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
            <p>
              Imagen {info.total ? info.index + 1 : 0} / {info.total}
            </p>
            {info.spacing ? <p className="text-amber-300">{info.spacing}</p> : null}
          </div>
          <div className="pointer-events-none absolute bottom-2 right-3 text-right text-xs leading-5 text-white/85 [text-shadow:0_1px_2px_#000]">
            <p>
              V: {info.ww} N: {info.wc}
            </p>
            <p>Zoom {Math.round(info.zoom * 100)} %</p>
          </div>
          {info.total > 1 ? (
            <input
              type="range"
              min={0}
              max={info.total - 1}
              value={info.index}
              onChange={(e) => void viewportRef.current?.setImageIdIndex(Number(e.target.value))}
              className="absolute right-2 top-1/2 h-48 -translate-y-1/2 [writing-mode:vertical-lr]"
              aria-label="Corte"
            />
          ) : null}
          {help ? (
            <div className="absolute right-4 top-4 w-72 rounded-xl bg-white/95 p-4 text-sm text-black shadow-xl">
              <p className="mb-2 font-semibold">Atajos</p>
              <ul className="space-y-1 text-xs">
                <li>Rueda o flechas: cambiar de corte</li>
                <li>Botón izquierdo: la herramienta elegida</li>
                <li>Botón central: mover · Botón derecho: zoom</li>
                <li>R: restablecer · I: invertir · Esc: cerrar</li>
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
