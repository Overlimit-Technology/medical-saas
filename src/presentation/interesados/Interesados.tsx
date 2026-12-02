"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useShellContext } from "@/presentation/shell/useShell";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { moneyShort } from "./leadInsights";
import { useLeadsViewModel } from "./LeadsViewModel";
import PipelineSwitcher from "./components/PipelineSwitcher";
import type { SeguimientoSummary } from "./seguimiento/SeguimientoBoard";

import Leads from "./Leads";

const CrmDashboard = dynamic(() => import("./tabs/CrmDashboard"), { ssr: false });
const CrmActivities = dynamic(() => import("./tabs/CrmActivities"), { ssr: false });
const SeguimientoBoard = dynamic(() => import("./seguimiento/SeguimientoBoard"), { ssr: false });

// Conversaciones y Contactos son secciones propias del CRM (menú lateral): aquí ya no se repiten.
// Seguimiento (las tareas de contacto en tablero) vive aquí como pestaña: es el trabajo diario con los interesados.
type CrmTab = "pipeline" | "followup" | "dashboard" | "activities";

const TABS: Array<{ id: CrmTab; label: string; param: string }> = [
  { id: "pipeline", label: "Embudo", param: "embudo" },
  { id: "followup", label: "Seguimiento", param: "seguimiento" },
  { id: "dashboard", label: "Resumen", param: "resumen" },
  { id: "activities", label: "Actividades", param: "actividades" },
];

/**
 * Interesados, sin ruido: el título con el embudo que se está viendo, las cifras que importan en una
 * sola línea de texto (con el pronóstico), las pestañas como texto con un subrayado que se desliza, y
 * debajo todo el alto para el trabajo. Embudo, Resumen y Actividades leen el mismo embudo (un solo
 * pedido); Seguimiento muestra las tareas de contacto en tablero (CRM fase 1, D-153).
 */
export default function Interesados() {
  const vm = useLeadsViewModel();
  const { state, actions } = vm;
  const shell = useShellContext();
  const [activeTab, setActiveTab] = useState<CrmTab>("pipeline");
  const [followup, setFollowup] = useState<SeguimientoSummary | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const ready = state.loaded && !state.loadError;
  const { open, conversionRate, openBudget, forecast, stalled } = state.insights;
  // Seguimiento usa las Tareas: solo para quien tiene ese permiso.
  const canTasks = Boolean(shell?.modules.some((m) => m.key === "tareas"));
  const tabs = useMemo(() => TABS.filter((t) => t.id !== "followup" || canTasks), [canTasks]);
  const onFollowup = activeTab === "followup";

  // ?vista=seguimiento|resumen|actividades (desde el inicio del CRM o enlaces antiguos a Seguimiento).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = TABS.find((t) => t.param === params.get("vista"));
    if (!wanted) return;
    setActiveTab(wanted.id);
    params.delete("vista");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
  }, []);
  // Si resulta que no tiene Tareas, vuelve al embudo.
  useEffect(() => {
    if (shell?.profile && activeTab === "followup" && !canTasks) setActiveTab("pipeline");
  }, [shell?.profile, activeTab, canTasks]);

  // Subrayado de la pestaña activa: se mide y se desliza hasta ella.
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    setBar(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, [activeTab, tabs.length]);

  return (
    <div className="-mb-12 flex h-[calc(100dvh-112px)] min-h-[600px] flex-col gap-4 lg:h-[calc(100dvh-100px)]">
      <header className="zs-in flex shrink-0 flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b border-slate-200/80">
        <div className="min-w-0 pb-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[24px] font-bold leading-tight tracking-[-0.5px] text-slate-900">Interesados</h1>
            {ready && state.pipelines.length > 0 && !onFollowup ? (
              <PipelineSwitcher
                pipelines={state.pipelines}
                active={state.activePipeline}
                openByPipeline={state.openByPipeline}
                onSelect={actions.selectPipeline}
                onCreate={actions.createPipeline}
                onFolder={actions.setPipelineFolder}
                onManage={() => {
                  setActiveTab("pipeline");
                  actions.setShowColumnEditor(true);
                }}
              />
            ) : null}
          </div>
          <p className="mt-1 text-[13px] text-slate-500">
            {onFollowup ? (
              followup ? (
                <>
                  <b className="font-semibold text-slate-800">
                    <Odometer value={followup.open} />
                  </b>{" "}
                  {followup.open === 1 ? "tarea abierta" : "tareas abiertas"} · <b className="font-semibold text-slate-800">{followup.review}</b> en revisión ·{" "}
                  <b className="font-semibold text-slate-800">{followup.done7}</b> {followup.done7 === 1 ? "hecha" : "hechas"} en 7 días
                </>
              ) : (
                "Llamar, escribir y seguir a cada persona a tiempo."
              )
            ) : ready ? (
              <>
                <b className="font-semibold text-slate-800">
                  <Odometer value={open} />
                </b>{" "}
                activos · <b className="font-semibold text-slate-800">
                  <Odometer value={`${conversionRate}%`} />
                </b>{" "}
                de conversión · <b className="font-semibold text-slate-800">{moneyShort(openBudget)}</b> en el embudo
                {forecast > 0 ? (
                  <span title="Valor de lo abierto ponderado por la probabilidad de cierre de su etapa">
                    {" "}
                    · <b className="font-semibold text-slate-800">{moneyShort(forecast)}</b> pronosticado
                  </span>
                ) : null}
                {stalled > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("pipeline");
                      actions.setQuickFilter("stalled");
                    }}
                    className="ml-1 font-medium text-[#a14806] underline-offset-2 hover:underline"
                    title="Más de 14 días en la misma etapa"
                  >
                    · {stalled} {stalled === 1 ? "estancado" : "estancados"}
                  </button>
                ) : null}
              </>
            ) : (
              "Personas que preguntaron y todavía no son pacientes."
            )}
          </p>
        </div>

        <div ref={tabsRef} role="tablist" aria-label="Secciones de Interesados" className="relative -mb-px flex max-w-full gap-5 overflow-x-auto [scrollbar-width:none]">
          {tabs.map(({ id, label }) => {
            const active = id === activeTab;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={cn(
                  "shrink-0 whitespace-nowrap pb-3 text-[13.5px] font-medium outline-none transition-colors duration-200 focus-visible:text-slate-900",
                  active ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                )}
              >
                {label}
              </button>
            );
          })}
          {bar ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 h-[2px] rounded-full bg-accent transition-[left,width] duration-300 [transition-timing-function:cubic-bezier(.22,1,.36,1)]"
              style={{ left: bar.left, width: bar.width }}
            />
          ) : null}
        </div>
      </header>

      <div key={activeTab} className="zs-in min-h-0 flex-1">
        {activeTab === "pipeline" ? (
          <Leads vm={vm} />
        ) : activeTab === "followup" ? (
          <SeguimientoBoard onSummary={setFollowup} />
        ) : (
          <section className="h-full overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            {activeTab === "dashboard" ? (
              <CrmDashboard columns={state.columns} leads={state.pipelineLeads} loading={!state.loaded} />
            ) : (
              <CrmActivities leads={state.pipelineLeads} loading={!state.loaded} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
