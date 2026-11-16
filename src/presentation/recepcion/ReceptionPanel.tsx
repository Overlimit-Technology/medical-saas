"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, GripVertical, Minus, Plus, RotateCcw, Settings2, SlidersHorizontal, Trash2, Building2 } from "lucide-react";
import { GRID_COLS, MAX_ROWS, WIDGETS, normalizeWidget, type PanelLayout, type PanelWidget, type WidgetKey } from "@/lib/reception/widgets";
import ChargePanel from "@/presentation/caja/ChargePanel";
import { useConfirm } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { Loading, Notice, PageHead, View, btnClass, zs } from "@/presentation/ui/zs";
import { toast } from "@/presentation/ui/toast";
import { useReceptionData } from "./useReceptionData";
import WidgetOptionsForm from "./WidgetOptionsForm";
import { WIDGET_VIEW } from "./widgets";
import { ReceptionContext } from "./widgets/shared";

type Meta = { source: "mine" | "clinic" | "factory"; canSetClinicDefault: boolean; available: WidgetKey[] };
const cx = (...p: Array<string | false | null | undefined>) => p.filter(Boolean).join(" ");
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("es-CL", { hour: "numeric", hourCycle: "h23", timeZone: "America/Santiago" }).format(new Date()));
  return h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
};

/**
 * Panel de inicio personalizable (centro de operaciones de recepción).
 * Cada persona agrega, quita, mueve y redimensiona sus widgets; se guarda en la base por usuario y sede.
 * Con `clinicDefault`, el Administrador edita el panel por defecto del equipo de la clínica.
 */
export default function ReceptionPanel({ firstName, clinicDefault = false }: { firstName?: string; clinicDefault?: boolean }) {
  const confirm = useConfirm();
  const reception = useReceptionData();
  const [layout, setLayout] = useState<PanelLayout | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(clinicDefault);
  const [gallery, setGallery] = useState(false);
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dragId, setDragId] = useState<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const scope = clinicDefault ? "?scope=clinic" : "";

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/recepcion/layout${scope}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error();
      setLayout(json.data.layout);
      setMeta({ source: json.data.source, canSetClinicDefault: json.data.canSetClinicDefault, available: json.data.available });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [scope]);
  useEffect(() => void load(), [load]);

  // Guardado automático (en la base, no en el navegador) un momento después del último cambio.
  const change = (fn: (widgets: PanelWidget[]) => PanelWidget[]) => {
    dirty.current = true;
    setLayout((l) => (l ? { ...l, widgets: fn(l.widgets) } : l));
  };
  useEffect(() => {
    if (!layout || !dirty.current) return;
    window.clearTimeout(timer.current);
    setSaveState("saving");
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/recepcion/layout${scope}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(layout) });
        if (!res.ok) throw new Error();
        dirty.current = false;
        setSaveState("saved");
        setMeta((m) => (m && !clinicDefault ? { ...m, source: "mine" } : m));
      } catch {
        setSaveState("error");
      }
    }, 600);
    return () => window.clearTimeout(timer.current);
  }, [layout, scope, clinicDefault]);

  const resize = (id: string, dw: number, dh: number) => change((ws) => ws.map((w) => (w.id === id ? normalizeWidget({ ...w, w: w.w + dw, h: w.h + dh }) : w)));
  const remove = (id: string) => change((ws) => ws.filter((w) => w.id !== id));
  const add = (key: WidgetKey) => {
    change((ws) => [...ws, normalizeWidget({ id: `${key}-${Date.now().toString(36)}`, key, ...WIDGETS[key].defaultSpan, options: {} })]);
    setGallery(false);
  };
  const moveOver = (overId: string) => {
    if (!dragId || dragId === overId) return;
    change((ws) => {
      const from = ws.findIndex((w) => w.id === dragId);
      const to = ws.findIndex((w) => w.id === overId);
      if (from < 0 || to < 0) return ws;
      const next = [...ws];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  };
  const nudge = (id: string, dir: -1 | 1) =>
    change((ws) => {
      const i = ws.findIndex((w) => w.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ws.length) return ws;
      const next = [...ws];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const reset = async () => {
    const ok = await confirm({
      title: clinicDefault ? "¿Volver al panel de fábrica?" : "¿Restablecer tu panel?",
      message: clinicDefault ? "El equipo que no haya personalizado su panel verá el de fábrica." : "Vuelve al panel predeterminado. Se pierden tus widgets y ajustes.",
      confirmLabel: "Sí, restablecer",
      tone: "danger",
    });
    if (!ok) return;
    window.clearTimeout(timer.current);
    dirty.current = false;
    const res = await fetch(`/api/recepcion/layout${scope}`, { method: "DELETE" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (res?.ok && json?.ok) {
      setLayout(json.data.layout);
      setMeta((m) => (m ? { ...m, source: json.data.source } : m));
      setSaveState("idle");
      toast("Panel restablecido");
    } else toast("No se pudo restablecer. Prueba de nuevo.");
  };

  const makeClinicDefault = async () => {
    if (!layout) return;
    const ok = await confirm({ title: "¿Usar este panel para toda la clínica?", message: "Lo verá quien no haya personalizado el suyo. Cada persona puede cambiarlo después.", confirmLabel: "Sí, usar para todos" });
    if (!ok) return;
    const res = await fetch("/api/recepcion/layout?scope=clinic", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(layout) }).catch(() => null);
    toast(res?.ok ? "Listo: es el panel predeterminado de la clínica" : "No se pudo guardar. Prueba de nuevo.");
  };

  const missing = meta ? meta.available.filter((k) => !layout?.widgets.some((w) => w.key === k)) : [];
  const optionsWidget = layout?.widgets.find((w) => w.id === optionsFor) ?? null;
  const today = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" }).format(new Date());

  return (
    <ReceptionContext.Provider value={reception}>
      <View label="Inicio">
        <PageHead
          tag={clinicDefault ? "Configuración" : today.charAt(0).toUpperCase() + today.slice(1)}
          title={clinicDefault ? "Panel de" : `${greeting()},`}
          accent={clinicDefault ? "recepción" : firstName || undefined}
          lead={clinicDefault ? "Este es el panel que ve el equipo la primera vez. Cada persona puede después armar el suyo." : editing ? "Arrastra para ordenar, cambia el tamaño y elige qué ver. Se guarda solo." : "Tu día en una pantalla: quién llega, quién espera y qué falta."}
          actions={
            <>
              {editing ? (
                <>
                  <span className="text-[13px] text-slate-500" role="status">{saveState === "saving" ? "Guardando…" : saveState === "saved" ? "Guardado" : saveState === "error" ? "No se pudo guardar" : ""}</span>
                  <button type="button" className={btnClass("quiet", "sm")} onClick={() => setGallery(true)} disabled={!missing.length}><Plus className="h-4 w-4" />Agregar widget</button>
                  <button type="button" className={btnClass("quiet", "sm")} onClick={() => void reset()}><RotateCcw className="h-4 w-4" />Restablecer</button>
                  {!clinicDefault && meta?.canSetClinicDefault ? <button type="button" className={btnClass("quiet", "sm")} onClick={() => void makeClinicDefault()}><Building2 className="h-4 w-4" />Usar para toda la clínica</button> : null}
                  {!clinicDefault ? <button type="button" className={btnClass("primary", "sm")} onClick={() => setEditing(false)}><Check className="h-4 w-4" />Listo</button> : null}
                </>
              ) : (
                <button type="button" className={btnClass("quiet", "sm")} onClick={() => setEditing(true)}><SlidersHorizontal className="h-4 w-4" />Editar panel</button>
              )}
            </>
          }
        />

        {loadError ? (
          <Notice tone="err">No pudimos cargar tu panel. <button type="button" className="font-semibold underline" onClick={() => void load()}>Reintentar</button></Notice>
        ) : !layout ? (
          <Loading shape="cards" />
        ) : !layout.widgets.length ? (
          <div className={zs.card}>
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <b className="font-display text-lg font-bold text-slate-900">Tu panel está vacío</b>
              <p className="text-sm text-slate-500">Agrega los widgets que quieras ver al entrar.</p>
              <button type="button" className={btnClass("primary", "sm")} onClick={() => { setEditing(true); setGallery(true); }}><Plus className="h-4 w-4" />Agregar widget</button>
            </div>
          </div>
        ) : (
          <div className="zs-dash-wrap">
            <div className="zs-dash-grid">
              {layout.widgets.map((w, index) => {
                const def = WIDGETS[w.key];
                const view = WIDGET_VIEW[w.key];
                const Icon = view.icon;
                const Body = view.Component;
                return (
                  <section
                    key={w.id}
                    data-w={w.w}
                    data-h={w.h}
                    aria-label={def.title}
                    draggable={editing}
                    onDragStart={(e) => { setDragId(w.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", w.id); }}
                    onDragEnd={() => setDragId(null)}
                    onDragOver={(e) => { if (dragId) { e.preventDefault(); moveOver(w.id); } }}
                    className={cx("zs-w zs-glass relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] p-4", editing && "cursor-grab ring-2 ring-[#50c9d5]/30", dragId === w.id && "opacity-60")}
                  >
                    <header className="mb-3 flex shrink-0 items-center gap-2.5">
                      {editing ? <GripVertical className="h-4 w-4 shrink-0 text-slate-400" aria-hidden /> : null}
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#50c9d5]/25 to-[#84d9e1]/25 text-[#17656c]"><Icon className="h-4 w-4" strokeWidth={1.9} /></span>
                      <h2 className="min-w-0 flex-1 truncate font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">{def.title}</h2>
                      {editing ? (
                        <div className="flex shrink-0 items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
                          <div className="flex items-center rounded-full border border-white/80 bg-white/80 text-slate-600" role="group" aria-label={`Ancho de ${def.title}`}>
                            <button type="button" className="grid h-7 w-7 place-items-center disabled:opacity-30" disabled={w.w <= def.minSpan.w} onClick={() => resize(w.id, -1, 0)} aria-label="Más angosto"><Minus className="h-3 w-3" /></button>
                            <span className="px-0.5 text-[11px] font-semibold tabular-nums" title="Ancho × alto">{w.w}×{w.h}</span>
                            <button type="button" className="grid h-7 w-7 place-items-center disabled:opacity-30" disabled={w.w >= GRID_COLS} onClick={() => resize(w.id, 1, 0)} aria-label="Más ancho"><Plus className="h-3 w-3" /></button>
                          </div>
                          <div className="flex items-center rounded-full border border-white/80 bg-white/80 text-slate-600" role="group" aria-label={`Alto de ${def.title}`}>
                            <button type="button" className="grid h-7 w-7 place-items-center disabled:opacity-30" disabled={w.h <= def.minSpan.h} onClick={() => resize(w.id, 0, -1)} aria-label="Más bajo"><Minus className="h-3 w-3" /></button>
                            <span className="text-[11px] font-semibold">alto</span>
                            <button type="button" className="grid h-7 w-7 place-items-center disabled:opacity-30" disabled={w.h >= MAX_ROWS} onClick={() => resize(w.id, 0, 1)} aria-label="Más alto"><Plus className="h-3 w-3" /></button>
                          </div>
                          <button type="button" className="grid h-7 w-7 place-items-center rounded-full border border-white/80 bg-white/80 text-[11px] font-bold text-slate-600 disabled:opacity-30" disabled={index === 0} onClick={() => nudge(w.id, -1)} aria-label="Mover antes">←</button>
                          <button type="button" className="grid h-7 w-7 place-items-center rounded-full border border-white/80 bg-white/80 text-[11px] font-bold text-slate-600 disabled:opacity-30" disabled={index === layout.widgets.length - 1} onClick={() => nudge(w.id, 1)} aria-label="Mover después">→</button>
                          <button type="button" className="grid h-7 w-7 place-items-center rounded-full border border-white/80 bg-white/80 text-slate-600 hover:text-slate-900" onClick={() => setOptionsFor(w.id)} aria-label={`Opciones de ${def.title}`}><Settings2 className="h-3.5 w-3.5" /></button>
                          <button type="button" className="grid h-7 w-7 place-items-center rounded-full border border-white/80 bg-white/80 text-[#b91c1c]" onClick={() => remove(w.id)} aria-label={`Quitar ${def.title}`}><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      ) : (
                        <>
                          {w.key !== "kpis" ? <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/80 hover:text-slate-900" onClick={() => setOptionsFor(w.id)} aria-label={`Opciones de ${def.title}`}><Settings2 className="h-4 w-4" /></button> : null}
                          {view.href ? <a href={view.href} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/80 bg-white/70 text-slate-600 hover:border-[#50c9d5] hover:text-slate-900" aria-label={`Abrir ${def.title}`}><ArrowUpRight className="h-4 w-4" /></a> : null}
                        </>
                      )}
                    </header>
                    <div className={cx("flex min-h-0 flex-1 flex-col", editing && "pointer-events-none select-none opacity-70")}>
                      <Body options={w.options} />
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}
      </View>

      <SidePanel open={gallery} onClose={() => setGallery(false)} title="Agregar widget" description="Solo aparecen los que tu cargo puede usar." width={420}>
        {missing.length ? (
          <ul className="flex flex-col gap-2.5">
            {missing.map((k) => {
              const Icon = WIDGET_VIEW[k].icon;
              return (
                <li key={k}>
                  <button type="button" onClick={() => add(k)} className="zs-glass-inner zs-lift flex w-full items-center gap-3 rounded-[16px] p-3.5 text-left">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#50c9d5]/25 to-[#84d9e1]/25 text-[#17656c]"><Icon className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-[15px] font-bold text-slate-900">{WIDGETS[k].title}</span>
                      <span className="block text-[13px] text-slate-500">{WIDGETS[k].description}</span>
                    </span>
                    <Plus className="h-4 w-4 shrink-0 text-[#17656c]" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Ya tienes todos los widgets disponibles en tu panel.</p>
        )}
      </SidePanel>

      <SidePanel open={Boolean(optionsWidget)} onClose={() => setOptionsFor(null)} title={optionsWidget ? `Opciones de ${WIDGETS[optionsWidget.key].title}` : ""} description="Los cambios se aplican y se guardan al tiro." width={420}>
        {optionsWidget ? (
          <WidgetOptionsForm
            widget={optionsWidget}
            doctors={reception.data?.doctors ?? []}
            onChange={(options) => change((ws) => ws.map((w) => (w.id === optionsWidget.id ? normalizeWidget({ ...w, options }) : w)))}
          />
        ) : null}
      </SidePanel>

      <ChargePanel appointmentId={reception.chargeId} onClose={reception.closeCharge} onCharged={reception.reload} />
    </ReceptionContext.Provider>
  );
}
