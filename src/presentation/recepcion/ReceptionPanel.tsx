"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Building2, Check, GripVertical, Plus, RotateCcw, Settings2, SlidersHorizontal, X } from "lucide-react";
import { GRID_COLS, MAX_ROWS, WIDGETS, normalizeWidget, type PanelLayout, type PanelWidget, type WidgetKey } from "@/lib/reception/widgets";
import ChargePanel from "@/presentation/caja/ChargePanel";
import { useConfirm } from "@/presentation/common/dialogs";
import { Choice, SettingPage } from "@/presentation/settings/kit";
import { Button, SidePanel } from "@/presentation/ui";
import { Loading, Notice, PageHead, View, zs } from "@/presentation/ui/zs";
import { toast } from "@/presentation/ui/toast";
import { useReceptionData } from "./useReceptionData";
import WidgetOptionsForm from "./WidgetOptionsForm";
import { WIDGET_VIEW } from "./widgets";
import { ReceptionContext } from "./widgets/shared";

type Meta = { source: "mine" | "clinic" | "factory"; canSetClinicDefault: boolean; available: WidgetKey[] };
const cx = (...p: Array<string | false | null | undefined>) => p.filter(Boolean).join(" ");
const WIDTHS = ["Angosto", "Mediano", "Ancho", "Todo el ancho"];
const HEIGHTS = ["Bajo", "Medio", "Alto", "Muy alto"];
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
  const [editing, setEditing] = useState(false);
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

  const resize = (id: string, size: { w?: number; h?: number }) => change((ws) => ws.map((w) => (w.id === id ? normalizeWidget({ ...w, ...size }) : w)));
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
      title: clinicDefault ? "¿Volver a la pantalla original?" : "¿Volver a tu panel original?",
      message: clinicDefault ? "Se pierden los cambios que hiciste aquí. Quienes armaron su propia pantalla la conservan." : "Se pierden los cambios que hiciste en tu panel.",
      confirmLabel: "Volver a la original",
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
      toast("Listo, volvió a la original");
    } else toast("No se pudo cambiar. Prueba de nuevo.");
  };

  const makeClinicDefault = async () => {
    if (!layout) return;
    const ok = await confirm({ title: "¿Usar este panel para toda la clínica?", message: "Lo verán quienes no hayan armado el suyo. Después cada persona puede cambiarlo.", confirmLabel: "Usar para todos" });
    if (!ok) return;
    const res = await fetch("/api/recepcion/layout?scope=clinic", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(layout) }).catch(() => null);
    toast(res?.ok ? "Listo: es el panel con el que parte tu equipo" : "No se pudo guardar. Prueba de nuevo.");
  };

  const missing = meta ? meta.available.filter((k) => !layout?.widgets.some((w) => w.key === k)) : [];
  const optionsWidget = layout?.widgets.find((w) => w.id === optionsFor) ?? null;
  const today = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" }).format(new Date());

  const optionsIndex = layout?.widgets.findIndex((w) => w.id === optionsFor) ?? -1;
  const optionsDef = optionsWidget ? WIDGETS[optionsWidget.key] : null;

  const actions = editing ? (
    <>
      {missing.length ? <Button size="sm" variant="secondary" icon={Plus} onClick={() => setGallery(true)}>Agregar</Button> : null}
      <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => void reset()}>Volver a la original</Button>
      {!clinicDefault && meta?.canSetClinicDefault ? <Button size="sm" variant="ghost" icon={Building2} onClick={() => void makeClinicDefault()}>Usar para toda la clínica</Button> : null}
      <Button size="sm" icon={Check} onClick={() => setEditing(false)}>Listo</Button>
    </>
  ) : (
    <Button size={clinicDefault ? "md" : "sm"} variant={clinicDefault ? "primary" : "secondary"} icon={SlidersHorizontal} disabled={!layout} onClick={() => setEditing(true)}>Editar</Button>
  );
  const howTo = "Arrastra para ordenar. En «Cambiar» eliges el tamaño y lo que muestra. Se guarda solo.";

  const content = (
    <>
        {loadError ? (
          <Notice tone="err">No se pudo cargar. <button type="button" className="font-semibold underline" onClick={() => void load()}>Reintentar</button></Notice>
        ) : !layout ? (
          <Loading shape="cards" />
        ) : !layout.widgets.length ? (
          <div className={zs.card}>
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <b className="font-display text-lg font-bold text-slate-900">Esta pantalla está vacía</b>
              <p className="text-[15px] text-slate-600">Agrega lo que quieras ver al entrar.</p>
              <Button icon={Plus} onClick={() => { setEditing(true); setGallery(true); }}>Agregar</Button>
            </div>
          </div>
        ) : (
          <div className="zs-dash-wrap">
            <div className="zs-dash-grid">
              {layout.widgets.map((w) => {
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
                    className={cx("zs-w zs-glass relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] p-4", editing && "cursor-grab ring-2 ring-accent/30", dragId === w.id && "opacity-60")}
                  >
                    <header className="mb-3 flex shrink-0 items-center gap-2.5">
                      {editing ? <GripVertical className="h-4 w-4 shrink-0 text-slate-400" aria-hidden /> : null}
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent/25 to-accent-2/25 text-accent-deep"><Icon className="h-4 w-4" strokeWidth={1.9} /></span>
                      <h2 className="min-w-0 flex-1 truncate font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">{def.title}</h2>
                      {editing ? (
                        <div className="flex shrink-0 items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
                          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:border-accent hover:text-slate-900" onClick={() => setOptionsFor(w.id)} aria-label={`Cambiar ${def.title}`}><Settings2 className="h-4 w-4" aria-hidden />Cambiar</button>
                          <button type="button" className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 hover:text-danger" onClick={() => remove(w.id)} aria-label={`Quitar ${def.title}`} title="Quitar"><X className="h-4 w-4" /></button>
                        </div>
                      ) : (
                        view.href ? <a href={view.href} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/80 bg-white/70 text-slate-600 hover:border-accent hover:text-slate-900" aria-label={`Abrir ${def.title}`}><ArrowUpRight className="h-4 w-4" /></a> : null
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
    </>
  );

  return (
    <ReceptionContext.Provider value={reception}>
      {clinicDefault ? (
        <SettingPage id="reception-panel" wide lead={editing ? howTo : "Lo primero que ve recepción al entrar. Después cada persona puede armar la suya."} state={saveState} actions={actions}>
          {content}
        </SettingPage>
      ) : (
        <View label="Inicio">
          <PageHead
            tag={today.charAt(0).toUpperCase() + today.slice(1)}
            title={`${greeting()},`}
            accent={firstName || undefined}
            lead={editing ? howTo : "Tu día en una pantalla: quién llega, quién espera y qué falta."}
            actions={
              <>
                {editing ? <span className="text-[13px] text-slate-500" role="status">{saveState === "saving" ? "Guardando…" : saveState === "saved" ? "Guardado" : saveState === "error" ? "No se pudo guardar" : ""}</span> : null}
                {actions}
              </>
            }
          />
          {content}
        </View>
      )}

      <SidePanel open={gallery} onClose={() => setGallery(false)} title="Agregar a la pantalla" description={clinicDefault ? "Cada persona verá solo lo que su cargo permite." : "Aparece lo que tu cargo permite."} width={420}>
        {missing.length ? (
          <ul className="flex flex-col gap-2.5">
            {missing.map((k) => {
              const Icon = WIDGET_VIEW[k].icon;
              return (
                <li key={k}>
                  <button type="button" onClick={() => add(k)} className="zs-glass-inner zs-lift flex w-full items-center gap-3 rounded-[16px] p-3.5 text-left">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent/25 to-accent-2/25 text-accent-deep"><Icon className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-[15px] font-bold text-slate-900">{WIDGETS[k].title}</span>
                      <span className="block text-[13px] text-slate-500">{WIDGETS[k].description}</span>
                    </span>
                    <Plus className="h-4 w-4 shrink-0 text-accent-deep" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Ya está todo en la pantalla.</p>
        )}
      </SidePanel>

      <SidePanel open={editing && Boolean(optionsWidget)} onClose={() => setOptionsFor(null)} title={optionsDef?.title ?? ""} description="Los cambios se ven y se guardan al tiro." width={420}>
        {optionsWidget && optionsDef ? (
          <div className="flex flex-col gap-6">
            <Choice label="Ancho" value={optionsWidget.w} options={WIDTHS.map((label, i) => ({ value: i + 1, label })).filter((o) => o.value >= optionsDef.minSpan.w && o.value <= GRID_COLS)} onChange={(w) => resize(optionsWidget.id, { w })} />
            <Choice label="Alto" value={optionsWidget.h} options={HEIGHTS.map((label, i) => ({ value: i + 1, label })).filter((o) => o.value >= optionsDef.minSpan.h && o.value <= MAX_ROWS)} onChange={(h) => resize(optionsWidget.id, { h })} />
            <WidgetOptionsForm
              widget={optionsWidget}
              doctors={reception.data?.doctors ?? []}
              onChange={(options) => change((ws) => ws.map((w) => (w.id === optionsWidget.id ? normalizeWidget({ ...w, options }) : w)))}
            />
            <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
              <Button size="sm" variant="secondary" icon={ArrowLeft} disabled={optionsIndex <= 0} onClick={() => nudge(optionsWidget.id, -1)}>Mover antes</Button>
              <Button size="sm" variant="secondary" icon={ArrowRight} disabled={!layout || optionsIndex >= layout.widgets.length - 1} onClick={() => nudge(optionsWidget.id, 1)}>Mover después</Button>
            </div>
          </div>
        ) : null}
      </SidePanel>

      <ChargePanel appointmentId={reception.chargeId} onClose={reception.closeCharge} onCharged={reception.reload} />
    </ReceptionContext.Provider>
  );
}
