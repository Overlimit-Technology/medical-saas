"use client";

/**
 * Inicio del CRM: la contactabilidad de hoy, sin ruido. Cuatro cifras (interesados activos, conversión,
 * seguimientos pendientes y pronóstico), el ciclo de vida de los contactos, las secciones del CRM con
 * su dato en vivo y, al costado, los próximos pasos con interesados y las tareas de contacto de hoy.
 * Solo muestra lo que la persona puede ver (Interesados con su seguimiento, Contactos).
 */
import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ChevronRight, MessageCircle, Plus } from "lucide-react";
import type { Lead } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { LIFECYCLE_DOT, LIFECYCLE_HINT, LIFECYCLE_LABEL, LIFECYCLE_ORDER, type Lifecycle } from "@/lib/crm/contacts";
import { dueGroup } from "@/lib/tasks/dates";
import type { TaskTypeKey } from "@/lib/tasks/catalog";
import { computeAllPipelinesStats, moneyShort, upcomingFollowUps } from "@/presentation/interesados/leadInsights";
import { TYPE_ICON, dueLabel, type Task } from "@/presentation/tareas/shared";
import { cn } from "@/presentation/ui/cn";
import { MetricTile, type MetricTone } from "@/presentation/ui/MetricTile";
import { Odometer } from "@/presentation/ui/Odometer";
import { btnClass, Skel } from "@/presentation/ui/zs";
import { useCrmModules, type CrmEntry } from "./useCrmModules";

type LeadsData = { columns: PipelineColumn[]; leads: Lead[] };
type ContactsSummary = { total: number; lifecycle: Record<Lifecycle, number>; consent: number; duplicates: number };

const CONTACT_TYPES = new Set(["CALL", "MESSAGE", "FOLLOW_UP", "CONFIRM"]);

function useJson<T>(url: string | null, pick: (json: Record<string, unknown>) => T | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    fetch(url, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (!alive) return;
        const v = json?.ok ? pick(json) : null;
        if (v) setData(v);
        else setError(true);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
    // pick es estable en la práctica (función de módulo o inline sin dependencias).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return { data, error };
}

export default function CrmHub() {
  const { ready, sections, has, clinicName, shell } = useCrmModules();
  const [now] = useState(() => new Date());
  const canLeads = has("interesados");
  const canMessage = has("mensajes");
  const inbox = useJson(ready && canMessage ? "/api/chat-meta/priorities" : null, (json) => ({
    waiting: Number(json.waiting), late: Number(json.late), target: Number(json.target),
  }));
  // Seguimiento es una pestaña de Interesados: hace falta ver Interesados y tener Tareas.
  const canTasks = has("interesados") && has("tareas");

  const leads = useJson<LeadsData>(ready && canLeads ? "/api/leads/pipeline" : null, (j) => ({ columns: (j.columns as PipelineColumn[]) ?? [], leads: (j.leads as Lead[]) ?? [] }));
  const contacts = useJson<ContactsSummary>(ready && canLeads ? "/api/crm/contacts?resumen=1" : null, (j) => j as unknown as ContactsSummary);
  const tasks = useJson<Task[]>(ready && canTasks ? "/api/tareas" : null, (j) => ((j.data as { tasks?: Task[] })?.tasks ?? []) as Task[]);

  const stats = useMemo(() => (leads.data ? computeAllPipelinesStats(leads.data.columns, leads.data.leads, now) : null), [leads.data, now]);
  const followUps = useMemo(() => (leads.data ? upcomingFollowUps(leads.data.columns, leads.data.leads, now).slice(0, 6) : []), [leads.data, now]);
  const colById = useMemo(() => new Map((leads.data?.columns ?? []).map((c) => [c.id, c])), [leads.data]);

  // Tareas de contacto abiertas (vencidas y de hoy), las mías primero.
  const todayTasks = useMemo(() => {
    if (!tasks.data) return [];
    return tasks.data
      .filter((t) => t.status === "OPEN" && !t.isBatch && (Boolean(t.lead) || CONTACT_TYPES.has(t.type)))
      .map((t) => ({ t, g: dueGroup(t.dueAt, t.dueHasTime, now) }))
      .filter((x) => x.g === "vencidas" || x.g === "hoy")
      .sort((a, b) => Number(b.t.mine) - Number(a.t.mine) || (a.g === b.g ? 0 : a.g === "vencidas" ? -1 : 1) || (a.t.dueAt ?? "").localeCompare(b.t.dueAt ?? ""));
  }, [tasks.data, now]);

  type Tile = { key: string; label: string; value: string | number; hint?: string; tone?: MetricTone; href?: string };
  const tiles: Tile[] = [];
  if (canLeads && stats) {
    const pending = stats.overdue + stats.dueToday;
    tiles.push({ key: "open", label: "Interesados activos", value: stats.open, hint: stats.newThisWeek > 0 ? `+${stats.newThisWeek} esta semana` : "Sin nuevos esta semana", href: "/crm/interesados" });
    tiles.push({ key: "conv", label: "Conversión", value: `${stats.conversionRate}%`, hint: `${stats.wonCount} ganados de ${stats.wonCount + stats.lostCount} cerrados`, href: "/crm/interesados" });
    tiles.push({
      key: "follow",
      label: "Seguimientos pendientes",
      value: pending,
      hint: pending > 0 ? `${stats.overdue} vencidos · ${stats.dueToday} para hoy` : "Todo al día",
      tone: stats.overdue > 0 ? "danger" : pending > 0 ? "warn" : "default",
      href: stats.overdue > 0 ? "/crm/interesados?filtro=overdue" : stats.dueToday > 0 ? "/crm/interesados?filtro=today" : "/crm/interesados",
    });
    tiles.push({ key: "forecast", label: "Pronóstico", value: moneyShort(stats.forecast), hint: `de ${moneyShort(stats.openBudget)} en los embudos`, href: "/crm/interesados" });
  } else if (canTasks && tasks.data) {
    tiles.push({ key: "tasks", label: "Tareas de contacto hoy", value: todayTasks.length, href: "/crm/interesados?vista=seguimiento" });
  }
  const tilesLoading = !ready || (canLeads && !stats && !leads.error);

  const metricOf = (key: CrmEntry["key"]): string | null => {
    switch (key) {
      case "interesados":
        // Embudo y seguimiento (tareas de contacto de hoy) en una línea: el seguimiento vive en Interesados.
        return stats
          ? `${stats.open} activos · ${moneyShort(stats.openBudget)} en el embudo${stats.stalled ? ` · ${stats.stalled} estancados` : ""}${tasks.data && todayTasks.length ? ` · ${todayTasks.length} tareas para hoy` : ""}`
          : null;
      case "mensajes":
        return inbox.data ? `${inbox.data.waiting} esperan respuesta · ${inbox.data.late} fuera de plazo` : null;
      case "contactos":
        return contacts.data ? `${contacts.data.total} contactos · ${contacts.data.consent} aceptan comunicaciones` : null;
      default:
        return null;
    }
  };
  const list = sections.filter((s) => s.key !== "crmInicio");
  const firstName = shell?.profile?.firstName;

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6">
      <header className="zs-in flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-4">
        <div className="min-w-0">
          <h1 className="font-display text-[24px] font-bold leading-tight tracking-[-0.5px] text-slate-900">{firstName ? `Hola, ${firstName}` : "CRM"}</h1>
          <p className="mt-1 text-[13px] text-slate-500">
            {clinicName ? `${clinicName} · ` : ""}
            Contactabilidad: interesados, conversaciones, contactos y su seguimiento.
          </p>
        </div>
        {canLeads ? (
          <Link href="/crm/interesados?nuevo=1" className={btnClass("primary", "sm", "!h-9")}>
            <Plus className="h-4 w-4" strokeWidth={2.2} />
            Nuevo interesado
          </Link>
        ) : null}
      </header>

      {ready && (canMessage || canLeads) && (
        <section aria-labelledby="crm-prioridades" className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
          <h2 id="crm-prioridades" className="font-display text-lg font-semibold">Qué atender primero</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {canMessage && (
              <li><Link href={inbox.data?.late ? "/crm/conversaciones?filtro=fuera-de-plazo" : "/crm/conversaciones"}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm focus-visible:outline-accent">
                <span className="font-semibold">{inbox.data?.late ? "Responder conversaciones fuera de plazo" : "Revisar conversaciones"}</span>
                <span className="text-slate-600">{inbox.data ? (inbox.data.late
                  ? `${inbox.data.late} superan el plazo de ${inbox.data.target} min`
                  : `${inbox.data.waiting} esperan respuesta`) : inbox.error ? "Abrir bandeja" : "Consultando…"}</span>
              </Link></li>
            )}
            {canLeads && stats && (stats.overdue > 0 || stats.dueToday > 0) && (
              <li><Link className="flex flex-wrap justify-between gap-2 py-3 text-sm focus-visible:outline-accent"
                href={stats.overdue ? "/crm/interesados?filtro=overdue" : "/crm/interesados?filtro=today"}>
                <span className="font-semibold">Retomar seguimientos</span>
                <span className="text-slate-600">{stats.overdue} vencidos · {stats.dueToday} para hoy</span>
              </Link></li>
            )}
            {canLeads && !canMessage && (!stats || (!stats.overdue && !stats.dueToday)) && (
              <li className="py-3 text-sm text-slate-600">{stats ? "Los seguimientos están al día." : leads.error ? "No se pudieron consultar los seguimientos." : "Consultando seguimientos…"}</li>
            )}
          </ul>
        </section>
      )}

      {tilesLoading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="rounded-2xl border border-slate-200/70 bg-white px-4 py-3.5">
              <Skel className="h-3 w-24" />
              <Skel className="mt-3 h-6 w-14" />
              <Skel className="mt-3 h-3 w-28" />
            </div>
          ))}
        </div>
      ) : tiles.length ? (
        <div className="zs-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t) => (
            <MetricTile key={t.key} label={t.label} value={t.value} hint={t.hint} tone={t.tone} href={t.href} />
          ))}
        </div>
      ) : null}

      {leads.error ? <p className="text-[13px] text-[#a14806]">No pudimos cargar los interesados. Lo demás funciona igual.</p> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Ciclo de vida de los contactos */}
          {canLeads ? (
            <section aria-label="Ciclo de vida">
              <div className="mb-2 flex items-center justify-between px-1">
                <h2 className="text-[12px] font-medium text-slate-500">Ciclo de vida de los contactos</h2>
                <Link href="/crm/contactos" className="text-[12.5px] font-medium text-accent-strong hover:underline">
                  Ver contactos
                </Link>
              </div>
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
                {contacts.data ? <LifecycleBar summary={contacts.data} /> : <Skel className="h-12 w-full rounded-xl" />}
              </div>
            </section>
          ) : null}

          {/* Secciones del CRM, con su dato en vivo */}
          <section aria-label="Secciones del CRM">
            <h2 className="mb-2 px-1 text-[12px] font-medium text-slate-500">Secciones</h2>
            <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
              {!ready
                ? Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex items-center gap-3 border-t border-slate-100 px-4 py-3 first:border-t-0" aria-hidden="true">
                      <Skel className="h-9 w-9 rounded-xl" />
                      <div className="flex-1">
                        <Skel className="h-3.5 w-28" />
                        <Skel className="mt-2 h-3 w-48" />
                      </div>
                    </div>
                  ))
                : list.map((m, i) => <SectionRow key={m.key} module={m} metric={metricOf(m.key)} index={i} />)}
            </div>
          </section>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-4">
          {canLeads ? (
            <aside className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white" aria-label="Próximos pasos con interesados">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="text-[14px] font-semibold text-slate-900">Próximos pasos</h2>
                <Link href="/crm/interesados" className="text-[12.5px] font-medium text-accent-strong hover:underline">
                  Ver todos
                </Link>
              </div>
              {!leads.data && !leads.error ? (
                <div className="flex flex-col gap-3 p-4" aria-hidden="true">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skel key={i} className="h-9 w-full rounded-lg" />
                  ))}
                </div>
              ) : followUps.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-slate-500">Todo al día: nadie con seguimiento vencido ni para esta semana.</p>
              ) : (
                <ul>
                  {followUps.map(({ lead, f }, i) => {
                    const col = colById.get(lead.columnId);
                    const phone = lead.phone.replace(/[^0-9]/g, "");
                    return (
                      <li key={lead.id} className="zs-row-in zs-quick-host group relative border-t border-slate-100 first:border-t-0" style={{ "--k": i } as CSSProperties}>
                        <Link href={`/crm/interesados?lead=${lead.id}`} className="flex items-center gap-3 px-4 py-2.5 outline-none transition-colors hover:bg-slate-50 focus-visible:bg-slate-50">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] font-medium text-slate-900">{lead.name || "Sin nombre"}</span>
                            <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-slate-500">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: col?.color ?? "#94a3b8" }} aria-hidden="true" />
                              <span className="truncate">{col?.name ?? "Sin etapa"}</span>
                            </span>
                          </span>
                          <span className={cn("shrink-0 text-[12px] transition-opacity group-hover:opacity-0", f.tone === "overdue" ? "text-[#be123c]" : f.tone === "today" ? "text-[#a14806]" : "text-slate-500")}>
                            {f.when.charAt(0).toUpperCase() + f.when.slice(1)}
                          </span>
                        </Link>
                        {phone ? (
                          <a
                            href={`https://wa.me/${phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Escribir por WhatsApp a ${lead.name}`}
                            title="WhatsApp"
                            className="zs-quick absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg border border-slate-200 bg-white text-[#047857] shadow-sm"
                          >
                            <MessageCircle className="h-4 w-4" strokeWidth={2} />
                          </a>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>
          ) : null}

          {canTasks ? (
            <aside className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white" aria-label="Tareas de contacto de hoy">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="text-[14px] font-semibold text-slate-900">Tareas de contacto de hoy</h2>
                <Link href="/crm/interesados?vista=seguimiento" className="text-[12.5px] font-medium text-accent-strong hover:underline">
                  Seguimiento
                </Link>
              </div>
              {!tasks.data && !tasks.error ? (
                <div className="flex flex-col gap-3 p-4" aria-hidden="true">
                  {Array.from({ length: 3 }, (_, i) => (
                    <Skel key={i} className="h-9 w-full rounded-lg" />
                  ))}
                </div>
              ) : todayTasks.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-slate-500">Nada vencido ni para hoy.</p>
              ) : (
                <ul>
                  {todayTasks.slice(0, 6).map(({ t, g }, i) => {
                    const Icon = TYPE_ICON[t.type as TaskTypeKey] ?? TYPE_ICON.OTHER;
                    return (
                      <li key={t.id} className="zs-row-in border-t border-slate-100 first:border-t-0" style={{ "--k": i } as CSSProperties}>
                        <Link href="/crm/interesados?vista=seguimiento" className="flex items-center gap-3 px-4 py-2.5 outline-none transition-colors hover:bg-slate-50 focus-visible:bg-slate-50">
                          <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] font-medium text-slate-900">{t.title}</span>
                            <span className="block truncate text-[12px] text-slate-500">{t.lead?.name ?? t.patient?.name ?? (t.mine ? "Tuya" : t.assignedToName ?? "Del equipo")}</span>
                          </span>
                          <span className={cn("shrink-0 text-[12px]", g === "vencidas" ? "font-semibold text-[#be123c]" : "text-slate-500")}>{dueLabel(t, now)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Ciclo de vida en una barra apilada; cada tramo con su cifra y un enlace a esa lista de Contactos. */
function LifecycleBar({ summary }: { summary: ContactsSummary }) {
  const total = Math.max(1, summary.total);
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Reparto de contactos por ciclo de vida">
        {LIFECYCLE_ORDER.map((l, i) =>
          summary.lifecycle[l] ? (
            <span
              key={l}
              className="zs-bar-grow h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${(summary.lifecycle[l] / total) * 100}%`, backgroundColor: LIFECYCLE_DOT[l], animationDelay: `${i * 90}ms` }}
              title={`${LIFECYCLE_LABEL[l]}: ${summary.lifecycle[l]}`}
            />
          ) : null,
        )}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
        {LIFECYCLE_ORDER.map((l) => (
          <li key={l}>
            <Link href={`/crm/contactos?ciclo=${l}`} title={LIFECYCLE_HINT[l]} className="group flex flex-col rounded-lg px-1 py-0.5 hover:bg-slate-50">
              <span className="flex items-center gap-1.5 text-[12px] text-slate-500 group-hover:text-slate-800">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: LIFECYCLE_DOT[l] }} aria-hidden="true" />
                {LIFECYCLE_LABEL[l]}
              </span>
              <span className="font-display text-[18px] font-bold tabular-nums text-slate-900">
                <Odometer value={summary.lifecycle[l]} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Una sección del CRM: ícono, nombre, su dato en vivo (o para qué sirve) y su contador. */
function SectionRow({ module: m, metric, index }: { module: CrmEntry; metric: string | null; index: number }) {
  return (
    <Link
      href={m.href}
      style={{ "--k": index } as CSSProperties}
      className="zs-row-in group flex items-center gap-3 border-t border-slate-100 px-4 py-3 outline-none transition-colors first:border-t-0 hover:bg-slate-50 focus-visible:bg-slate-50"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 transition-colors duration-200 group-hover:bg-accent/15 group-hover:text-accent-strong">
        <m.Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-slate-900">{m.shortLabel ?? m.label}</span>
        <span className="block truncate text-[12.5px] text-slate-500">{metric ?? m.description}</span>
      </span>
      {m.count > 0 ? (
        <span className={cn("grid h-5 min-w-[20px] place-items-center rounded-full px-1.5 text-[11px] font-semibold", m.counterTone === "danger" ? "bg-[#e5484d] text-white" : "bg-slate-100 text-slate-600")}>{m.count}</span>
      ) : null}
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-slate-500" strokeWidth={2} />
    </Link>
  );
}
