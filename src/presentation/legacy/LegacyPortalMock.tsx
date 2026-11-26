"use client";

import { type ComponentType, useMemo, useState } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  FileText,
  FolderOpen,
  MessageSquare,
  Phone,
  Search,
  Sparkles,
  User,
  Users,
  Video,
  Waves,
  Wifi,
  Zap,
  LogOut,
} from "lucide-react";

type ViewKey =
  | "roadmap"
  | "progress"
  | "meetings"
  | "reports"
  | "requests"
  | "account";

const NAV_ITEMS: Array<{ key: ViewKey; label: string; icon: ComponentType<{ className?: string }> }> = [
  { key: "roadmap", label: "Roadmap del proyecto", icon: Sparkles },
  { key: "progress", label: "Seguimiento del progreso", icon: Waves },
  { key: "meetings", label: "Reuniones y accesos", icon: CalendarDays },
  { key: "reports", label: "Reportes y resúmenes", icon: FileText },
  { key: "requests", label: "Solicitudes", icon: Zap },
  { key: "account", label: "Mi cuenta", icon: User },
];

const REPORT_FILTERS = ["Todos", "Levantamiento", "Configuración", "Informe", "Capacitación"];

const REQUEST_ROWS = [
  {
    title: "Agregar nueva prestación: Ecocardiograma",
    date: "18/04/2026",
    type: "Cambio de configuración",
    priority: "Alta",
    status: "En revisión",
    color: "amber",
  },
  {
    title: "Error al generar boleta electrónica N°00123",
    date: "10/04/2026",
    type: "Soporte técnico",
    priority: "Alta",
    status: "Resuelto",
    color: "emerald",
  },
  {
    title: "¿Cuándo estará disponible el módulo de telemedicina?",
    date: "05/04/2026",
    type: "Consulta",
    priority: "Normal",
    status: "Respondido",
    color: "cyan",
  },
];

const REPORT_ROWS = [
  ["Levantamiento de procesos clínicos", "12/03/2026", "Pablo Reyes", "Levantamiento", "2.4 MB", "PDF"],
  ["Propuesta de configuración — Módulo Agenda", "28/03/2026", "Pablo Reyes", "Configuración", "1.8 MB", "PDF"],
  ["Informe de avance — Semana 7", "15/04/2026", "Pablo Reyes", "Informe", "0.9 MB", "PDF"],
  ["Manual de usuario — Recepción", "30/04/2026", "Pablo Reyes", "Capacitación", "Pendiente", "—"],
  ["Informe de avance — Semana 12", "12/05/2026", "Pablo Reyes", "Informe", "Pendiente", "—"],
];

const MEETINGS = [
  ["Revisión de prestaciones cargadas", "25/04/2026 · 15:00 hrs", "Dra. Lorena Flores · Karla Flores · Pablo Reyes"],
  ["Revisión módulo de agenda médica", "06/05/2026 · 10:00 hrs", "Dra. Lorena Flores · Pablo Reyes"],
  ["Validación flujos de caja y facturación", "20/05/2026 · 15:00 hrs", "Dra. Lorena Flores · Pablo Reyes"],
];

const ACCOUNT_USERS = [
  ["Dra. Lorena Flores", "l.flores@clinicamunay.cl", "Administrador", "Completado"],
  ["Karla Flores", "k.flores@clinicamunay.cl", "Administrador", "Completado"],
];

const ROADMAP_PHASES = [
  { label: "Kick-off y levantamiento", owner: "Pablo Reyes", start: "03/03/2026", end: "16/03/2026", state: "Completado", progress: 100, tone: "emerald" },
  { label: "Configuración", owner: "Pablo Reyes", start: "17/03/2026", end: "27/04/2026", state: "En curso", progress: 67, tone: "cyan" },
  { label: "Capacitación", owner: "Pablo Reyes", start: "28/04/2026", end: "08/06/2026", state: "Próximo", progress: 0, tone: "slate" },
  { label: "Piloto y puesta en marcha", owner: "Pablo Reyes", start: "09/06/2026", end: "20/07/2026", state: "Próximo", progress: 0, tone: "slate" },
  { label: "Seguimiento continuo", owner: "Pablo Reyes", start: "21/07/2026", end: "18/08/2026", state: "Próximo", progress: 0, tone: "slate" },
];

const WEEK_PROGRESS = [5, 12, 18, 22, 28, 33, 38, 42];

function badgeClass(tone: "emerald" | "amber" | "cyan" | "slate") {
  if (tone === "emerald") return "bg-success-soft text-success";
  if (tone === "amber") return "bg-warning-soft text-warning";
  if (tone === "cyan") return "bg-accent-soft text-accent-strong";
  return "bg-surface-2 text-ink-2";
}

export default function LegacyPortalMock() {
  const [activeView, setActiveView] = useState<ViewKey>("roadmap");
  const [reportFilter, setReportFilter] = useState("Todos");

  const header = useMemo(() => {
    switch (activeView) {
      case "roadmap":
        return {
          title: "Roadmap del proyecto",
          subtitle: "Su proyecto avanza según lo planeado. Fase actual: Configuración",
        };
      case "progress":
        return {
          title: "Seguimiento del progreso",
          subtitle: "Vista resumen del avance general del proyecto de implementación.",
        };
      case "meetings":
        return {
          title: "Reuniones y accesos",
          subtitle: "Gestione sus sesiones de trabajo con el equipo Zensya.",
        };
      case "reports":
        return {
          title: "Reportes y resúmenes",
          subtitle: "Documentación oficial de su proyecto Zensya.",
        };
      case "requests":
        return {
          title: "Solicitudes",
          subtitle: "Comuníquese directamente con el equipo Zensya para soporte, cambios o consultas.",
        };
      case "account":
        return {
          title: "Mi cuenta",
          subtitle: "Datos de su organización y preferencias del sistema.",
        };
    }
  }, [activeView]);

  return (
    <main className="min-h-screen bg-[#f7fafc] text-ink">
      <div className="flex min-h-screen">
        <aside className="hidden w-[235px] shrink-0 border-r border-line bg-surface xl:flex xl:flex-col">
          <div className="p-5">
            <div className="rounded-2xl bg-surface-2 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Cliente</p>
              <p className="mt-2 text-2xl font-semibold text-ink">Clínica Munay</p>
              <p className="mt-1 text-sm text-ink-2">RUT 77.123.456-8</p>
            </div>
            <div className="mt-4 rounded-xl border border-warning/30 bg-warning-soft px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-warning">
              Cliente Zensya
            </div>
          </div>

          <div className="px-3 pb-4">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Menú</p>
            <nav className="mt-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.key === activeView;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveView(item.key)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm transition ${
                      active
                        ? "bg-accent-soft text-accent-strong shadow-sm"
                        : "text-ink-2 hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="font-medium">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="mt-auto border-t border-line px-5 py-4">
            <form action="/api/auth/logout" method="post" className="mb-4">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-line hover:bg-surface-2"
              >
                <LogOut className="h-4 w-4" />
                Cerrar sesión
              </button>
            </form>
            <p className="text-sm text-ink-2">Sistema operativo</p>
            <p className="mt-1 text-xs text-ink-3">Zensya HIS v2.4.1</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
            <div className="flex items-center justify-between gap-4 px-6 py-4 lg:px-8">
              <div>
                <h1 className="text-2xl font-semibold text-ink">{header.title}</h1>
                <p className="mt-1 text-sm text-ink-2">Bienvenida de vuelta, Dra. Flores · 22/04/2026</p>
              </div>

              <div className="flex items-center gap-3">
                <button className="hidden items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 py-2 text-sm font-medium text-ink-2 md:inline-flex">
                  <Search className="h-4 w-4" />
                  Comunidad Privada
                </button>
                <button className="rounded-xl border border-line p-2.5 text-ink-2">
                  <Bell className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2 shadow-sm">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-mid text-sm font-semibold text-white">
                    LF
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink">Dra. Lorena Flores</p>
                    <p className="text-xs text-ink-2">Administrador</p>
                  </div>
                </div>
              </div>
            </div>
          </header>

          <section className="flex-1 px-6 py-6 lg:px-8">
            <div className="rounded-[28px] border border-line bg-surface p-6 shadow-[0_22px_60px_-38px_rgba(15,23,42,0.45)]">
              <div className="mb-6 rounded-2xl border border-accent/30 bg-gradient-to-r from-cyan-50 to-white px-5 py-4 text-sm text-accent-strong">
                Vista demo del portal clásico. Estas pantallas son referenciales por ahora y no tienen funcionalidad real.
              </div>

              {activeView === "roadmap" && <RoadmapView />}
              {activeView === "progress" && <ProgressView />}
              {activeView === "meetings" && <MeetingsView />}
              {activeView === "reports" && (
                <ReportsView reportFilter={reportFilter} onChangeFilter={setReportFilter} />
              )}
              {activeView === "requests" && <RequestsView />}
              {activeView === "account" && <AccountView />}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function RoadmapView() {
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-2">Su proyecto avanza según lo planeado. Fase actual: <span className="font-semibold text-accent-strong">Configuración</span></p>

      <div className="grid gap-4 xl:grid-cols-4">
        <StatCard label="Avance total" value="42%" hint="Semana 7 de 24" tone="cyan" />
        <StatCard label="Hitos cumplidos" value="6" hint="de 14 en total" tone="emerald" />
        <StatCard label="Hitos pendientes" value="8" hint="próximo: 29/04/2026" tone="amber" />
        <StatCard label="Fase actual" value="Configuración" hint="Vence 27/04/2026" tone="slate" large />
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <div className="flex items-center justify-between border-b border-line px-6 py-5">
          <h2 className="text-xl font-semibold text-ink">Carta Gantt del proyecto</h2>
          <div className="flex items-center gap-4 text-sm text-ink-2">
            <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-success" />Completado</span>
            <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-cyan-700" />En curso</span>
            <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-line" />Próximo</span>
          </div>
        </div>

        <div className="px-6 py-5">
          <div className="mb-4 grid grid-cols-[240px_repeat(6,minmax(0,1fr))] gap-4 text-xs font-semibold uppercase tracking-[0.18em] text-ink-3">
            <span />
            <span>Mar</span>
            <span>Abr</span>
            <span>May</span>
            <span>Jun</span>
            <span>Jul</span>
            <span>Ago</span>
          </div>

          <div className="space-y-4">
            {ROADMAP_PHASES.map((phase) => (
              <div key={phase.label} className="grid grid-cols-[240px_minmax(0,1fr)] gap-4">
                <div className="pt-1">
                  <div className="flex items-start gap-3">
                    <span className={`mt-2 h-3 w-3 rounded-full ${phase.tone === "emerald" ? "bg-success" : phase.tone === "cyan" ? "bg-cyan-700" : "bg-ink-3"}`} />
                    <div>
                      <p className="font-medium text-ink">{phase.label}</p>
                      <p className="mt-1 text-sm text-ink-2">{phase.owner}</p>
                    </div>
                  </div>
                </div>

                <div className="relative rounded-2xl bg-surface-2 px-4 py-4">
                  <div className="absolute inset-y-0 left-1/3 w-px bg-amber-300/80" />
                  <div
                    className={`relative h-6 rounded-full ${
                      phase.tone === "emerald"
                        ? "bg-success"
                        : phase.tone === "cyan"
                          ? "bg-cyan-800"
                          : "bg-line"
                    }`}
                    style={{ width: `${phase.progress > 0 ? Math.max(phase.progress, 18) : 42}%` }}
                  >
                    {phase.progress > 0 && (
                      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-white">
                        {phase.progress}%
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-ink-2">
                    {phase.start} — {phase.end}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-10 rounded-3xl border border-line">
            <div className="border-b border-line px-6 py-4">
              <h3 className="text-lg font-semibold text-ink">Detalle de fases</h3>
            </div>
            {ROADMAP_PHASES.map((phase) => (
              <div key={`${phase.label}-detail`} className="grid grid-cols-[1.8fr_repeat(3,minmax(0,1fr))] items-center border-b border-line px-6 py-4 last:border-b-0">
                <p className={`font-medium ${phase.label === "Configuración" ? "text-ink" : "text-ink-2"}`}>{phase.label}</p>
                <p className="text-sm text-ink-2">{phase.start}</p>
                <p className="text-sm text-ink-2">{phase.end}</p>
                <div className="flex items-center justify-end gap-4">
                  <div className="h-2.5 w-28 rounded-full bg-surface-2">
                    <div
                      className={`h-2.5 rounded-full ${
                        phase.tone === "emerald"
                          ? "bg-success"
                          : phase.tone === "cyan"
                            ? "bg-cyan-800"
                            : "bg-ink-3"
                      }`}
                      style={{ width: `${phase.progress > 0 ? phase.progress : 70}%` }}
                    />
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClass(phase.tone as "emerald" | "amber" | "cyan" | "slate")}`}>
                    {phase.state}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProgressView() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 xl:grid-cols-4">
        <StatCard label="Implementación total" value="42%" hint="En tiempo según plan" tone="cyan" />
        <StatCard label="Hitos cumplidos" value="6" hint="Última: Mapeo de agenda" tone="emerald" />
        <StatCard label="Hitos pendientes" value="8" hint="Próximo: 29/04/2026" tone="amber" />
        <StatCard label="Próximo entregable" value="Configuración Módulos" hint="Vence 29/04/2026" tone="slate" large />
      </div>

      <div className="rounded-2xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm text-warning">
        <span className="font-semibold">Atención:</span> La carga de prestaciones pendiente puede impactar el cierre de la fase de Configuración. Coordinada para el 29/04.
      </div>

      <div className="rounded-3xl border border-line px-6 py-5">
        <h2 className="text-lg font-semibold text-ink">Avance semanal (%)</h2>
        <div className="mt-6 grid gap-3 md:grid-cols-4 xl:grid-cols-8">
          {WEEK_PROGRESS.map((value, index) => (
            <div key={index} className="rounded-2xl bg-surface-2 px-3 py-4">
              <p className="text-center text-sm font-semibold text-ink-2">{value}%</p>
              <div className="mt-3 h-28 rounded-xl bg-line p-1">
                <div
                  className={`${index === WEEK_PROGRESS.length - 1 ? "bg-cyan-800" : "bg-accent-soft"} rounded-[10px]`}
                  style={{ height: `${Math.max(value * 2, 12)}px`, marginTop: `${Math.max(100 - value * 2, 0)}px` }}
                />
              </div>
              <p className="mt-3 text-center text-xs text-ink-2">Sem {index + 1}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-lg font-semibold text-ink">Hitos del proyecto</h2>
        </div>
        {[
          ["Kick-off realizado", "03/03/2026", "Completado", "emerald"],
          ["Levantamiento de procesos completado", "12/03/2026", "Completado", "emerald"],
          ["Configuración de usuarios base", "20/03/2026", "Completado", "emerald"],
          ["Carga de prestaciones médicas", "29/04/2026", "Próximo", "slate"],
          ["Configuración módulo de agenda", "06/05/2026", "Próximo", "slate"],
          ["Inicio capacitación recepción", "28/04/2026", "Próximo", "slate"],
        ].map(([label, date, status, tone]) => (
          <div key={label} className="grid grid-cols-[1.6fr_180px_160px] items-center border-b border-line px-6 py-5 last:border-b-0">
            <div className="flex items-center gap-4">
              <span className={`flex h-8 w-8 items-center justify-center rounded-full border ${tone === "emerald" ? "border-emerald-500 text-success" : "border-line text-ink-3"}`}>
                {tone === "emerald" ? <Check className="h-4 w-4" /> : null}
              </span>
              <p className={`font-medium ${tone === "emerald" ? "text-ink-2 line-through" : "text-ink"}`}>{label}</p>
            </div>
            <p className="text-sm text-ink-2">{date}</p>
            <div className="text-right">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClass(tone as "emerald" | "amber" | "cyan" | "slate")}`}>
                {status}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MeetingsView() {
  return (
    <div className="space-y-6">
      <div className="rounded-[28px] border border-accent/30 bg-gradient-to-r from-cyan-50 to-white px-7 py-6">
        <div className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-strong">Próxima reunión</p>
            <h2 className="mt-3 text-3xl font-semibold text-ink">Revisión de prestaciones cargadas</h2>
            <p className="mt-3 flex flex-wrap gap-4 text-sm text-ink-2">
              <span className="inline-flex items-center gap-2"><CalendarDays className="h-4 w-4" />25/04/2026 · 15:00 hrs</span>
              <span className="inline-flex items-center gap-2"><Users className="h-4 w-4" />Dra. Lorena Flores, Karla Flores, Pablo Reyes</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="grid grid-cols-4 gap-3">
              {[
                ["01", "Días"],
                ["22", "HRS"],
                ["50", "MIN"],
                ["38", "SEG"],
              ].map(([value, label]) => (
                <div key={label} className="rounded-2xl border border-line bg-surface px-4 py-3 text-center shadow-sm">
                  <p className="text-4xl font-semibold text-accent-strong">{value}</p>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">{label}</p>
                </div>
              ))}
            </div>
            <button className="inline-flex items-center gap-2 rounded-2xl bg-cyan-800 px-5 py-4 text-sm font-semibold text-white">
              <Video className="h-4 w-4" />
              Unirse a la videollamada
            </button>
          </div>
        </div>
      </div>

      <div className="inline-flex rounded-2xl bg-surface-2 p-1">
        <button className="rounded-2xl bg-surface px-5 py-2 text-sm font-semibold text-ink shadow-sm">Próximas reuniones</button>
        <button className="rounded-2xl px-5 py-2 text-sm font-semibold text-ink-2">Historial</button>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        {MEETINGS.map(([title, date, members]) => (
          <div key={title} className="grid grid-cols-[72px_1fr_120px] items-center border-b border-line px-6 py-5 last:border-b-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
              <Video className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-ink">{title}</h3>
              <p className="mt-1 text-sm text-ink-2">{date} · {members}</p>
            </div>
            <button className="justify-self-end text-sm font-semibold text-accent-strong">
              Acceder
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReportsView({
  reportFilter,
  onChangeFilter,
}: {
  reportFilter: string;
  onChangeFilter: (value: string) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 xl:grid-cols-2">
        <StatCard label="Docs entregados" value="3" hint="Listos para descarga" tone="emerald" />
        <StatCard label="Docs pendientes" value="2" hint="Próximo: 30/04/2026" tone="amber" />
      </div>

      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
          <Search className="h-4 w-4 text-ink-3" />
          <input
            value=""
            readOnly
            placeholder="Buscar documento..."
            className="w-full bg-transparent text-sm text-ink-2 outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {REPORT_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => onChangeFilter(filter)}
              className={`rounded-2xl px-4 py-2 text-sm font-medium transition ${
                reportFilter === filter
                  ? "bg-accent-soft text-accent-strong ring-1 ring-cyan-200"
                  : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink"
              }`}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <div className="grid grid-cols-[1.8fr_140px_120px_170px_110px_90px] border-b border-line bg-surface-2 px-6 py-4 text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">
          <span>Documento</span>
          <span>Fecha</span>
          <span>Autor</span>
          <span>Tipo</span>
          <span>Tamaño</span>
          <span />
        </div>

        {REPORT_ROWS.map(([name, date, author, type, size, cta], index) => (
          <div key={`${name}-${index}`} className="grid grid-cols-[1.8fr_140px_120px_170px_110px_90px] items-center border-b border-line px-6 py-4 last:border-b-0">
            <div className="flex items-center gap-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
                <FolderOpen className="h-4 w-4" />
              </div>
              <p className="font-medium text-ink">{name}</p>
            </div>
            <p className="text-sm text-ink-2">{date}</p>
            <p className="text-sm text-ink-2">{author}</p>
            <span className="w-fit rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink-2">{type}</span>
            <p className="text-sm text-ink-2">{size}</p>
            <div className="text-right">
              {cta === "PDF" ? (
                <button className="rounded-xl bg-accent-soft px-3 py-2 text-xs font-semibold text-accent-strong">PDF</button>
              ) : (
                <span className="text-sm text-ink-3">Pendiente</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function RequestsView() {
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button className="rounded-2xl bg-cyan-800 px-6 py-3 text-sm font-semibold text-white shadow-sm">+ Nueva solicitud</button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Total solicitudes" value="3" hint="Historial completo" tone="cyan" />
        <StatCard label="En revisión" value="1" hint="Resp. en <24 hrs hábiles" tone="amber" />
        <StatCard label="Resueltas" value="1" hint="Cerradas con éxito" tone="emerald" />
      </div>

      <div className="rounded-2xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm text-warning">
        Como cliente Premium, su tiempo de respuesta garantizado es de <span className="font-semibold">24 horas hábiles</span>. Para urgencias puede contactar a su ejecutivo directo.
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <div className="grid grid-cols-[1.8fr_180px_120px_160px_40px] border-b border-line bg-surface-2 px-6 py-4 text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">
          <span>Solicitud</span>
          <span>Tipo</span>
          <span>Prioridad</span>
          <span>Estado</span>
          <span />
        </div>

        {REQUEST_ROWS.map((row) => (
          <div key={row.title} className="grid grid-cols-[1.8fr_180px_120px_160px_40px] items-center border-b border-line px-6 py-5 last:border-b-0">
            <div>
              <p className="font-medium text-ink">{row.title}</p>
              <p className="mt-1 text-sm text-ink-2">{row.date}</p>
            </div>
            <p className="text-sm text-ink-2">{row.type}</p>
            <p className={`text-sm font-medium ${row.priority === "Alta" ? "text-warning" : "text-ink-2"}`}>{row.priority}</p>
            <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${badgeClass(row.color as "emerald" | "amber" | "cyan" | "slate")}`}>
              {row.status}
            </span>
            <ChevronDown className="justify-self-end text-ink-3" />
          </div>
        ))}
      </div>
    </div>
  );
}

function AccountView() {
  return (
    <div className="space-y-6">
      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <div className="overflow-hidden rounded-3xl border border-line">
          <SectionHeader icon={<FolderOpen className="h-4 w-4" />} title="Datos de la clínica" />
          <InfoRow label="Razón social" value="Clínica Munay SpA" />
          <InfoRow label="RUT" value="77.123.456-8" />
          <InfoRow label="Dirección" value="Av. Providencia 1.650, Providencia" />
          <InfoRow label="Ciudad" value="Santiago, Región Metropolitana" />
          <InfoRow label="Teléfono" value="+56 2 2890 4512" />
          <InfoRow label="Email contacto" value="l.flores@clinicamunay.cl" />
        </div>

        <div className="space-y-5">
          <div className="overflow-hidden rounded-3xl border border-line">
            <SectionHeader icon={<Wifi className="h-4 w-4" />} title="Conexión con SII" />
            <div className="space-y-4 px-6 py-5">
              <div className="flex items-center justify-between">
                <p className="font-medium text-ink">Boletas electrónicas</p>
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-success">
                  <span className="h-3 w-3 rounded-full bg-success" />
                  Conectado
                </span>
              </div>
              <div className="rounded-2xl bg-success-soft px-4 py-3 text-sm text-success">
                Integración activa con SII. Certificado digital válido hasta 12/2026.
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-3xl border border-line">
            <SectionHeader icon={<FileText className="h-4 w-4" />} title="Facturación" />
            <InfoRow label="Plan" value="Zensya Premium" />
            <InfoRow label="Ciclo" value="Mensual" />
            <InfoRow label="Próximo cobro" value="01/05/2026" />
            <InfoRow label="Monto" value="$490.000 CLP" highlighted />
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <SectionHeader icon={<User className="h-4 w-4" />} title="Su ejecutivo de cuenta" />
        <div className="flex flex-col gap-5 px-6 py-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-mid text-lg font-semibold text-white">PR</div>
            <div>
              <p className="text-xl font-semibold text-ink">Pablo Reyes</p>
              <p className="text-sm text-ink-2">Customer Success Manager</p>
              <p className="mt-2 text-sm text-ink-2">pablo.reyes@zensya.cl · +56 9 8180 8448</p>
            </div>
          </div>

          <div className="flex gap-3">
            <button className="inline-flex items-center gap-2 rounded-2xl bg-accent-soft px-4 py-2 text-sm font-semibold text-accent-strong">
              <MessageSquare className="h-4 w-4" />
              Email
            </button>
            <button className="inline-flex items-center gap-2 rounded-2xl border border-success/30 bg-success-soft px-4 py-2 text-sm font-semibold text-success">
              <Phone className="h-4 w-4" />
              WhatsApp
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-3">
            <Users className="h-4 w-4 text-ink-2" />
            <h2 className="text-lg font-semibold text-ink">Usuarios autorizados</h2>
          </div>
          <button className="rounded-2xl bg-accent-soft px-4 py-2 text-sm font-semibold text-accent-strong">+ Invitar usuario</button>
        </div>

        {ACCOUNT_USERS.map(([name, email, role, state]) => (
          <div key={email} className="grid grid-cols-[1fr_140px_140px] items-center border-b border-line px-6 py-5 last:border-b-0">
            <div className="flex items-center gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-strong">
                {name.charAt(0)}
              </div>
              <div>
                <p className="font-medium text-ink">{name}</p>
                <p className="mt-1 text-sm text-ink-2">{email}</p>
              </div>
            </div>
            <div className="text-right">
              <span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-ink-2">{role}</span>
            </div>
            <div className="text-right">
              <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">{state}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  tone,
  large = false,
}: {
  label: string;
  value: string;
  hint: string;
  tone: "emerald" | "amber" | "cyan" | "slate";
  large?: boolean;
}) {
  const accent =
    tone === "emerald"
      ? "border-t-4 border-t-emerald-500"
      : tone === "amber"
        ? "border-t-4 border-t-amber-500"
        : tone === "cyan"
          ? "border-t-4 border-t-cyan-700"
          : "border-t-4 border-t-amber-700";

  return (
    <div className={`rounded-3xl border border-line bg-surface px-6 py-5 ${accent}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">{label}</p>
      <p className={`mt-4 font-semibold text-ink ${large ? "text-[2.4rem] leading-none" : "text-[3rem] leading-none"}`}>{value}</p>
      <p className="mt-3 text-sm text-ink-2">{hint}</p>
    </div>
  );
}

function SectionHeader({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-line px-6 py-4">
      <span className="text-ink-2">{icon}</span>
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
    </div>
  );
}

function InfoRow({
  label,
  value,
  highlighted = false,
}: {
  label: string;
  value: string;
  highlighted?: boolean;
}) {
  return (
    <div className="grid grid-cols-[180px_1fr] items-center border-b border-line px-6 py-4 last:border-b-0">
      <span className="text-sm text-ink-2">{label}</span>
      <span className={`text-right text-sm ${highlighted ? "font-semibold text-accent-strong" : "font-medium text-ink"}`}>{value}</span>
    </div>
  );
}
