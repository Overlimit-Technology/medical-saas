"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Columns2, Contrast, Download, Ellipsis, ExternalLink, EyeOff, FileText, Loader2, Maximize, Minus, Plus, RotateCcw, RotateCw, Share2, SunMedium, Trash2, X, ZoomIn } from "lucide-react";
import { imageTypeName } from "@/lib/imaging/modality";
import { useFocusTrap } from "@/presentation/common/dialogs/useFocusTrap";
import { chileShortDate } from "@/presentation/shell/format";
import type { ImagingStudy } from "../types";
import ReadingPanel from "./dicom/ReadingPanel";
import { MainButton, Option, Question, RemoveSheet, Sheet, SheetGroup, SheetRow, Slider } from "./dicom/ViewerParts";
import { shareImage } from "./openStudy";

const START = { zoom: 1, x: 0, y: 0, turn: 0, light: 0, contrast: 0, invert: false };
const MAX_ZOOM = 10;
const PHOTO_PHRASES = ["Buena evolución.", "Mejoría parcial.", "Sin cambios respecto del control anterior.", "Se sugiere control."];
const EXAM_PHRASES = ["Dentro de lo esperado.", "Sin hallazgos de importancia.", "Se sugiere control.", "Se sugiere repetir el examen."];

/**
 * Fotos, radiografías en JPG y exámenes en PDF, con el mismo aspecto y los mismos botones que el visor de estudios:
 * la imagen al centro, la lectura al lado y todo lo demás en «Más».
 */
export default function PictureViewer({
  patient,
  item,
  position,
  onMove,
  canExport,
  canShare,
  onCompare,
  onRemove,
  onChanged,
  onClose,
}: {
  patient: { id: string; name: string };
  item: ImagingStudy;
  /** «3 de 12», para pasar a la anterior y a la siguiente. */
  position: { index: number; total: number };
  onMove: (step: 1 | -1) => void;
  canExport: boolean;
  canShare: boolean;
  /** Con otra foto de la misma zona, el antes y después. */
  onCompare?: () => void;
  onRemove?: (reason: string) => Promise<void>;
  onChanged: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(START);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [row, setRow] = useState<"zoom" | "light" | null>(null);
  const [more, setMore] = useState(false);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [shared, setShared] = useState(Boolean(item.shared));
  const [privacy, setPrivacy] = useState(false);
  const [removing, setRemoving] = useState<"ask" | "busy" | null>(null);
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const isPdf = item.mimeType === "application/pdf";
  const type = imageTypeName(item);
  const about = [type, item.studyName === type ? null : item.studyName, chileShortDate(item.studiedAt)].filter(Boolean).join(" · ");
  useFocusTrap(root, true);

  useEffect(() => {
    setView(START);
    setNatural(null);
    setFailed(false);
    setRow(null);
    setDraft(null);
    setShared(Boolean(item.shared));
  }, [item.id, item.shared]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.tone === "ok" ? 2600 : 6000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  /** Lo escrito y no guardado no se pierde al cerrar ni al pasar a otra imagen. */
  const guard = useCallback((go: () => void) => (draft?.trim() ? setLeaving({ go }) : go()), [draft]);
  const move = useCallback((step: 1 | -1) => position.total > 1 && guard(() => onMove(step)), [guard, onMove, position.total]);

  /** Acerca hacia un punto de la pantalla (medido desde el centro). */
  const zoomTo = useCallback((factor: number, at = { x: 0, y: 0 }) => {
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * factor));
      if (zoom === 1) return { ...v, zoom, x: 0, y: 0 };
      const k = zoom / v.zoom;
      return { ...v, zoom, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k };
    });
  }, []);
  const fromCenter = (clientX: number, clientY: number) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  };

  // La rueda se escucha a mano: React la registra como pasiva y no deja frenar el desplazamiento de la página.
  useEffect(() => {
    const el = stage.current;
    if (!el || isPdf) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomTo(e.deltaY < 0 ? 1.18 : 1 / 1.18, fromCenter(e.clientX, e.clientY));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isPdf, zoomTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (leaving) return setLeaving(null);
        if (removing) return setRemoving(null);
        if (more) return setMore(false);
        return guard(onClose);
      }
      if (leaving || removing || more || (target && /textarea|select|input/i.test(target.tagName))) return;
      if (e.key === "ArrowRight") return move(1);
      if (e.key === "ArrowLeft") return move(-1);
      if (isPdf) return;
      if (e.key === "+" || e.key === "=") zoomTo(1.25);
      else if (e.key === "-") zoomTo(0.8);
      else if (e.key.toLowerCase() === "r") setView(START);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [guard, isPdf, leaving, more, move, onClose, removing, zoomTo]);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = null;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const all = Array.from(pointers.current.values());
    if (all.length === 2) {
      const gap = Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y);
      if (pinch.current) zoomTo(gap / pinch.current, fromCenter((all[0].x + all[1].x) / 2, (all[0].y + all[1].y) / 2));
      pinch.current = gap;
      return;
    }
    setView((v) => (v.zoom > 1 ? { ...v, x: v.x + e.clientX - before.x, y: v.y + e.clientY - before.y } : v));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
  };

  const toggleShare = async () => {
    try {
      const now = await shareImage(patient.id, item.id, !shared);
      setShared(now);
      setNotice({ tone: "ok", text: now ? "Ya lo puede ver en su portal." : "Ya no lo ve en su portal." });
      onChanged();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "No se pudo cambiar." });
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = `${item.imageUrl}?download=1`;
    a.download = "";
    a.click();
    setMore(false);
  };

  const sideways = view.turn % 180 !== 0;
  const fit = natural && box.w && box.h ? Math.min(box.w / (sideways ? natural.h : natural.w), box.h / (sideways ? natural.w : natural.h)) : 0;
  const filter = `brightness(${1 + view.light / 125}) contrast(${1 + (view.contrast * (view.contrast > 0 ? 1.6 : 0.8)) / 100})${view.invert ? " invert(1)" : ""}`;

  const tools = isPdf ? null : (
    <>
      <MainButton icon={ZoomIn} label="Acercar" on={row === "zoom"} expanded={row === "zoom"} onClick={() => setRow((r) => (r === "zoom" ? null : "zoom"))} />
      <MainButton icon={SunMedium} label="Contraste" on={row === "light"} expanded={row === "light"} onClick={() => setRow((r) => (r === "light" ? null : "light"))} />
      <MainButton icon={RotateCw} label="Girar" onClick={() => setView((v) => ({ ...v, turn: (v.turn + 90) % 360, x: 0, y: 0 }))} />
      {onCompare ? <MainButton icon={Columns2} label="Comparar" onClick={() => guard(onCompare)} /> : null}
    </>
  );
  const side = (
    <>
      <MainButton icon={FileText} label="Lectura" on={reading} expanded={reading} dot={!reading && Boolean(item.reading || item.observation)} onClick={() => setReading((v) => !v)} />
      <MainButton icon={Ellipsis} label="Más" on={more} expanded={more} onClick={() => setMore((v) => !v)} />
    </>
  );
  const arrow = "absolute top-1/2 z-10 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]";

  return createPortal(
    <div ref={root} className="fixed inset-0 z-[9400] flex flex-col bg-[#05090b] font-sans text-white" role="dialog" aria-modal="true" aria-label={`Imagen: ${item.studyName}`}>
      <header className="flex items-center gap-2 border-b border-white/10 px-3 py-1.5 md:gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold md:text-base">{privacy ? "Paciente oculto" : patient.name}</p>
          <p className="truncate text-xs text-white/65">
            {about}
            {position.total > 1 ? ` · ${position.index + 1} de ${position.total}` : ""}
          </p>
        </div>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Herramientas">{tools}</nav>
        <div className="flex flex-1 items-center justify-end gap-1">
          <div className="hidden items-center gap-1 md:flex">{side}</div>
          <button type="button" onClick={() => guard(onClose)} aria-label="Cerrar" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white/85 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]">
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {row && !isPdf ? (
            <div className="order-2 flex items-center gap-2 overflow-x-auto border-t border-white/10 px-3 py-2 md:order-none md:flex-wrap md:justify-center md:border-b md:border-t-0">
              {row === "zoom" ? (
                <>
                  <Option icon={Minus} label="Alejar" disabled={view.zoom <= 1} onClick={() => zoomTo(0.8)} />
                  <span className="w-14 text-center text-sm tabular-nums">{Math.round(view.zoom * 100)} %</span>
                  <Option icon={Plus} label="Acercar" onClick={() => zoomTo(1.25)} />
                  <Option icon={Maximize} label="Ver completa" onClick={() => setView((v) => ({ ...v, zoom: 1, x: 0, y: 0 }))} />
                </>
              ) : (
                <>
                  <Slider label="Brillo" value={view.light} onChange={(light) => setView((v) => ({ ...v, light }))} />
                  <Slider label="Contraste" value={view.contrast} onChange={(contrast) => setView((v) => ({ ...v, contrast }))} />
                  <Option icon={RotateCcw} label="Original" onClick={() => setView((v) => ({ ...v, light: 0, contrast: 0, invert: false }))} />
                  <Option icon={Contrast} label="Invertir" on={view.invert} onClick={() => setView((v) => ({ ...v, invert: !v.invert }))} />
                </>
              )}
            </div>
          ) : null}
          <div
            ref={stage}
            className={`relative min-h-0 flex-1 touch-none overflow-hidden ${view.zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
            {...(isPdf ? {} : { onPointerDown: onDown, onPointerMove, onPointerUp: onUp, onPointerCancel: onUp })}
            onDoubleClick={(e) => !isPdf && zoomTo(view.zoom > 1 ? 0 : 2.5, fromCenter(e.clientX, e.clientY))}
          >
            {failed ? (
              <div className="absolute inset-0 grid place-items-center px-6 text-center" role="alert">
                <div>
                  <p className="text-sm">No se pudo abrir. Revisa tu internet y prueba de nuevo.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFailed(false);
                      setAttempt((n) => n + 1);
                    }}
                    className="mt-3 inline-flex h-11 items-center rounded-full bg-[#50C9D5] px-5 text-sm font-semibold text-[#0d1b2a]"
                  >
                    Reintentar
                  </button>
                </div>
              </div>
            ) : isPdf ? (
              <>
                <iframe key={item.id} src={item.imageUrl ?? undefined} title={item.studyName} className="h-full w-full border-0 bg-white" />
                {/* El teléfono muestra solo la primera página dentro de la app. */}
                <a href={item.imageUrl ?? undefined} target="_blank" rel="noopener" className="absolute bottom-3 left-1/2 inline-flex h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-[#50C9D5] px-5 text-sm font-semibold text-[#0d1b2a] shadow-xl md:hidden">
                  <ExternalLink className="h-4 w-4" aria-hidden /> Ver todas las páginas
                </a>
              </>
            ) : (
              <>
                {!natural ? (
                  <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm" role="status">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abriendo la imagen…
                  </p>
                ) : null}
                {/* eslint-disable-next-line @next/next/no-img-element -- llega por la ruta privada, no pasa por el optimizador */}
                <img
                  key={`${item.id}-${attempt}`}
                  src={item.imageUrl ? `${item.imageUrl}${attempt ? `?r=${attempt}` : ""}` : undefined}
                  alt={`${type}: ${item.studyName}`}
                  draggable={false}
                  onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
                  onError={() => setFailed(true)}
                  className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
                  style={{
                    width: natural ? natural.w * fit : undefined,
                    height: natural ? natural.h * fit : undefined,
                    visibility: natural ? "visible" : "hidden",
                    transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${view.turn}deg)`,
                    filter,
                  }}
                />
              </>
            )}
            {position.total > 1 ? (
              <>
                <button type="button" className={`${arrow} left-3 max-md:h-10 max-md:w-10`} aria-label="Imagen anterior" onClick={() => move(-1)}>
                  <ChevronLeft className="h-6 w-6" aria-hidden />
                </button>
                <button type="button" className={`${arrow} right-3 max-md:h-10 max-md:w-10`} aria-label="Imagen siguiente" onClick={() => move(1)}>
                  <ChevronRight className="h-6 w-6" aria-hidden />
                </button>
              </>
            ) : null}
            {notice ? (
              <p role="status" className={`absolute bottom-16 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2 rounded-full px-4 py-2 text-center text-sm font-medium shadow-xl ${notice.tone === "ok" ? "bg-white text-[#0d1b2a]" : "bg-[#7f1d1d] text-white"}`}>
                {notice.text}
              </p>
            ) : null}
          </div>
        </div>

        {reading ? (
          <aside className="absolute inset-x-0 bottom-0 z-20 h-[64%] rounded-t-3xl border-t border-white/15 bg-[#10181d] shadow-2xl md:static md:h-auto md:w-[360px] md:shrink-0 md:rounded-none md:border-l md:border-t-0 md:shadow-none">
            <ReadingPanel
              key={item.id}
              patientId={patient.id}
              imagingId={item.id}
              reportUrl={null}
              about={about}
              measures={null}
              keys={[]}
              note={item.observation}
              phrases={item.kind === "PHOTO" ? PHOTO_PHRASES : isPdf ? EXAM_PHRASES : undefined}
              draft={draft}
              onDraft={setDraft}
              onSaved={() => {
                setNotice({ tone: "ok", text: "Lectura guardada en la ficha." });
                onChanged();
              }}
              onJump={() => undefined}
              onJumpKey={() => undefined}
              reportOpen={false}
              onReport={() => undefined}
              onClose={() => setReading(false)}
            />
          </aside>
        ) : null}
      </div>

      <nav className="flex items-stretch gap-1 border-t border-white/10 px-1 pb-[max(.25rem,env(safe-area-inset-bottom))] pt-1 md:hidden" aria-label="Herramientas">
        {tools}
        {side}
      </nav>

      {more ? (
        <Sheet title="Más" onClose={() => setMore(false)}>
          {canExport || canShare ? (
            <SheetGroup title="Descargar y compartir">
              {canExport ? <SheetRow icon={Download} label="Descargar" detail={isPdf ? "El PDF tal como llegó" : "La imagen original"} onClick={download} /> : null}
              {canShare ? <SheetRow icon={Share2} label="El paciente lo ve en su portal" detail="Solo para mirar. No ve tu lectura ni las notas" checked={shared} onClick={() => void toggleShare()} /> : null}
            </SheetGroup>
          ) : null}
          {onRemove ? (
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
            {!isPdf ? (
              <SheetRow
                icon={RotateCcw}
                label="Volver al inicio"
                detail="Deshace el giro, el acercamiento y el contraste"
                onClick={() => {
                  setView(START);
                  setMore(false);
                }}
              />
            ) : null}
            <SheetRow icon={EyeOff} label="Ocultar el nombre" detail="Para mostrarle la pantalla a otra persona" checked={privacy} onClick={() => setPrivacy((v) => !v)} />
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
              setNotice({ tone: "error", text: e instanceof Error ? e.message : "No se pudo quitar." });
            });
          }}
        />
      ) : null}
      {leaving ? (
        <Question
          title="Tu lectura no está guardada"
          text="Si sigues ahora, se pierde lo que escribiste."
          actions={[
            {
              label: "Volver a la lectura",
              onClick: () => {
                setLeaving(null);
                setReading(true);
              },
            },
            {
              label: "Seguir sin guardar",
              onClick: () => {
                setLeaving(null);
                setDraft(null);
                leaving.go();
              },
            },
          ]}
        />
      ) : null}
    </div>,
    document.body,
  );
}
