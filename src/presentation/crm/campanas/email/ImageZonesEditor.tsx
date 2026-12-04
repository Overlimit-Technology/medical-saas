"use client";

/**
 * Editor de una imagen ya diseñada (por ejemplo, una pieza de la agencia): marcar zonas que llevan a un
 * enlace y poner un botón encima. Las zonas se guardan en % de la imagen; al enviar, el correo corta la
 * imagen en trozos con su enlace (ver `renderSlicedImage`), así funciona en todos los clientes de correo.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AlignCenter, AlignLeft, AlignRight, MousePointerClick, Trash2, X } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { OVERLAY_BAND_PX, safeUrl, type EmailBlock, type EmailStyles, type ImageZone } from "@/lib/crm/emailDesign";
import { crmInput, Field, Switch } from "../../ui";
import { ChipField } from "./vars";

type ImageBlock = Extract<EmailBlock, { type: "image" }>;
type Drag =
  | { kind: "draw"; x0: number; y0: number; x: number; y: number }
  | { kind: "move"; id: string; dx: number; dy: number }
  | { kind: "resize"; id: string }
  | { kind: "button" };

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 10) / 10;
const zid = () => `z_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function ImageZonesEditor({ block: b, styles: st, onChange, onClose }: { block: ImageBlock; styles: EmailStyles; onChange: (b: ImageBlock) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<string | null>(b.zones[0]?.id ?? null);
  const [shownW, setShownW] = useState(0);
  // Último bloque, para que los arrastres no trabajen con una copia vieja.
  const latest = useRef(b);
  latest.current = b;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setShownW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Escala entre el correo (ancho del bloque) y lo que se ve aquí, para dibujar el botón a su tamaño real.
  const emailW = ((st.width - 64) * b.width) / 100;
  const k = shownW && emailW ? shownW / emailW : 1;

  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
  };
  const setZones = (zones: ImageZone[]) => onChange({ ...latest.current, zones });
  const patchZone = (id: string, patch: Partial<ImageZone>) => setZones(latest.current.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)));

  function down(e: ReactPointerEvent, d: Drag) {
    e.preventDefault();
    e.stopPropagation();
    box.current?.setPointerCapture(e.pointerId);
    setDrag(d);
  }
  function move(e: ReactPointerEvent) {
    if (!drag) return;
    const p = at(e);
    const cur = latest.current;
    if (drag.kind === "draw") setDrag({ ...drag, x: p.x, y: p.y });
    else if (drag.kind === "button" && cur.overlay) onChange({ ...cur, overlay: { ...cur.overlay, y: round(p.y) } });
    else if (drag.kind === "move") {
      const z = cur.zones.find((x) => x.id === drag.id);
      if (z) patchZone(z.id, { x: round(clamp(p.x - drag.dx, 0, 100 - z.w)), y: round(clamp(p.y - drag.dy, 0, 100 - z.h)) });
    } else if (drag.kind === "resize") {
      const z = cur.zones.find((x) => x.id === drag.id);
      if (z) patchZone(z.id, { w: round(clamp(p.x - z.x, 2, 100 - z.x)), h: round(clamp(p.y - z.y, 2, 100 - z.y)) });
    }
  }
  function up() {
    if (drag?.kind === "draw") {
      const x = Math.min(drag.x0, drag.x);
      const y = Math.min(drag.y0, drag.y);
      const w = Math.abs(drag.x - drag.x0);
      const h = Math.abs(drag.y - drag.y0);
      if (w >= 2 && h >= 2 && latest.current.zones.length < 8) {
        const z: ImageZone = { id: zid(), x: round(x), y: round(y), w: round(w), h: round(h), url: "", label: "" };
        setZones([...latest.current.zones, z]);
        setSelected(z.id);
      }
    }
    setDrag(null);
  }

  const ov = b.overlay;
  const full = b.zones.length >= 8;
  const draft = drag?.kind === "draw" ? { x: Math.min(drag.x0, drag.x), y: Math.min(drag.y0, drag.y), w: Math.abs(drag.x - drag.x0), h: Math.abs(drag.y - drag.y0) } : null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/45 p-4" role="dialog" aria-modal="true" aria-label="Zonas y botón de la imagen" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="zs-in flex max-h-[92vh] w-full max-w-[1100px] flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-accent-mist text-accent-strong">
            <MousePointerClick className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[16px] font-bold text-slate-900">Zonas con enlace y botón encima</p>
            <p className="text-[12.5px] text-slate-500">Arrastra sobre la imagen para marcar una zona. Cada zona lleva a su propio enlace.</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="min-h-0 flex-1 overflow-auto bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:14px_14px] p-5">
            <div
              ref={box}
              className={cn("relative mx-auto w-full max-w-[640px] touch-none select-none", full ? "cursor-default" : "cursor-crosshair")}
              onPointerDown={(e) => {
                if (full) return;
                const p = at(e);
                setSelected(null);
                down(e, { kind: "draw", x0: p.x, y0: p.y, x: p.x, y: p.y });
              }}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={b.url} alt={b.alt} draggable={false} className="block w-full rounded-lg shadow-sm" />

              {b.zones.map((z, i) => {
                const on = z.id === selected;
                const ok = Boolean(safeUrl(z.url));
                return (
                  <div
                    key={z.id}
                    className={cn("absolute rounded-md border-2 transition-colors", on ? "border-accent-strong bg-accent/25" : ok ? "border-accent bg-accent/15" : "border-amber-400 bg-amber-300/20")}
                    style={{ left: `${z.x}%`, top: `${z.y}%`, width: `${z.w}%`, height: `${z.h}%`, cursor: "move" }}
                    onPointerDown={(e) => {
                      const p = at(e);
                      setSelected(z.id);
                      down(e, { kind: "move", id: z.id, dx: p.x - z.x, dy: p.y - z.y });
                    }}
                  >
                    <span className={cn("absolute left-1 top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold", ok ? "bg-accent text-ink" : "bg-amber-400 text-ink")}>{i + 1}</span>
                    <span
                      aria-label="Cambiar tamaño"
                      className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-accent-strong shadow"
                      onPointerDown={(e) => {
                        setSelected(z.id);
                        down(e, { kind: "resize", id: z.id });
                      }}
                    />
                  </div>
                );
              })}

              {draft ? <div className="pointer-events-none absolute rounded-md border-2 border-dashed border-accent-strong bg-accent/20" style={{ left: `${draft.x}%`, top: `${draft.y}%`, width: `${draft.w}%`, height: `${draft.h}%` }} /> : null}

              {ov ? (
                <div className="absolute inset-x-0 flex -translate-y-1/2 px-3" style={{ top: `${ov.y}%`, height: OVERLAY_BAND_PX * k, justifyContent: ov.align === "left" ? "flex-start" : ov.align === "right" ? "flex-end" : "center", alignItems: "center" }}>
                  <button
                    type="button"
                    title="Arrastra para subir o bajar el botón"
                    className="cursor-ns-resize whitespace-nowrap font-bold shadow-lg ring-2 ring-white/70"
                    style={{ background: st.buttonBg, color: st.buttonText, borderRadius: st.buttonRadius, fontSize: st.fontSize * k, padding: `${13 * k}px ${26 * k}px`, fontFamily: st.font }}
                    onPointerDown={(e) => down(e, { kind: "button" })}
                  >
                    {ov.label || "Botón"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-slate-100 p-4 md:w-[330px] md:border-l md:border-t-0">
            <section className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13.5px] font-bold text-slate-900">Botón encima de la imagen</p>
                <Switch
                  label="Mostrar botón encima"
                  checked={Boolean(ov)}
                  onChange={(v) => onChange({ ...b, overlay: v ? { label: b.cta || "Agendar hora", url: b.link || "https://", y: 80, align: "center" } : null })}
                />
              </div>
              {ov ? (
                <>
                  <Field label="Texto del botón">
                    <ChipField ariaLabel="Texto del botón" maxLength={60} value={ov.label} onChange={(label) => onChange({ ...b, overlay: { ...ov, label } })} />
                  </Field>
                  <Field label="Lleva a" hint={safeUrl(ov.url) ? undefined : "Escribe una dirección https:// para que el botón se vea en el correo"}>
                    <input className={crmInput} maxLength={1000} value={ov.url} placeholder="https://" onChange={(e) => onChange({ ...b, overlay: { ...ov, url: e.target.value } })} />
                  </Field>
                  <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Alineación del botón">
                    {(
                      [
                        ["left", AlignLeft, "Izquierda"],
                        ["center", AlignCenter, "Centro"],
                        ["right", AlignRight, "Derecha"],
                      ] as const
                    ).map(([v, Icon, label]) => (
                      <button key={v} type="button" aria-label={label} aria-pressed={ov.align === v} onClick={() => onChange({ ...b, overlay: { ...ov, align: v } })} className={cn("grid h-7 flex-1 place-items-center rounded-lg transition", ov.align === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
                        <Icon className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-slate-400">Arrástralo en la imagen para subirlo o bajarlo. Las zonas no llevan enlace en la franja del botón.</p>
                </>
              ) : (
                <p className="text-[12px] leading-relaxed text-slate-500">Útil cuando la pieza no trae botón: lo pones tú, con los colores de Estilos.</p>
              )}
            </section>

            <section className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[13.5px] font-bold text-slate-900">Zonas con enlace</p>
                <span className="text-[12px] text-slate-400">{b.zones.length}/8</span>
              </div>
              {b.zones.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-[12.5px] leading-relaxed text-slate-500">
                  Arrastra sobre la imagen para marcar, por ejemplo, el botón «Agendar» que ya trae la pieza o cada producto de una grilla.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {b.zones.map((z, i) => (
                    <li key={z.id} className={cn("flex flex-col gap-2 rounded-xl border p-2.5 transition", z.id === selected ? "border-accent bg-accent-mist/40" : "border-slate-200")} onFocusCapture={() => setSelected(z.id)}>
                      <div className="flex items-center gap-2">
                        <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold", safeUrl(z.url) ? "bg-accent text-ink" : "bg-amber-400 text-ink")}>{i + 1}</span>
                        <input className={cn(crmInput, "h-8")} maxLength={80} value={z.label} placeholder="Qué es (ej.: Botón agendar)" aria-label={`Descripción de la zona ${i + 1}`} onChange={(e) => patchZone(z.id, { label: e.target.value })} />
                        <button type="button" aria-label={`Quitar zona ${i + 1}`} onClick={() => setZones(b.zones.filter((x) => x.id !== z.id))} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-danger">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <input className={cn(crmInput, "h-8")} maxLength={1000} value={z.url} placeholder="https://" aria-label={`Enlace de la zona ${i + 1}`} onChange={(e) => patchZone(z.id, { url: e.target.value })} />
                    </li>
                  ))}
                </ul>
              )}
              {b.zones.some((z) => !safeUrl(z.url)) ? <p className="text-[11.5px] text-amber-600">Las zonas en amarillo no tienen un enlace válido y no se usan al enviar.</p> : null}
            </section>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          <p className="text-[12px] text-slate-400">Al enviar, la imagen se corta en trozos con su enlace: así funciona en Gmail, Outlook y Apple Mail.</p>
          <button type="button" className={btnClass("primary", "sm")} onClick={onClose}>
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
