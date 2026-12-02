"use client";

/**
 * Campañas del CRM, con el diseño de Interesados: título con las cifras en una línea, atajos por
 * estado con su cantidad y una tarjeta por campaña con su embudo (visitas → clics → inscritos →
 * asistieron), que se llena al aparecer, y sus canales. Al abrir una, el detalle va al costado.
 * Los datos los trae la página (CampaignsService, D-154); aquí solo se muestran y se filtran.
 */
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CalendarHeart, Megaphone, Plus, Search, X } from "lucide-react";
import type { CampaignDto } from "@/server/campaigns/CampaignsService";
import type { MassStatus } from "@/presentation/events/types";
import { ChannelIcon } from "@/presentation/interesados/components/channels";
import type { LeadChannel } from "@/domain/leads/entities/Lead";
import { cn } from "@/presentation/ui/cn";
import { useLiquidBox } from "@/presentation/ui/motion";
import { Odometer } from "@/presentation/ui/Odometer";
import { btnClass } from "@/presentation/ui/zs";
import CampaignPanel from "./CampaignPanel";
import Funnel from "./Funnel";
import { campaignStatus, dateRange, money, STATUS_LABEL, STATUS_TONE, todayChile, type CampaignStatus } from "./shared";

type Filter = "curso" | "terminadas" | "archivadas" | "todas";
const FILTERS: Array<{ key: Filter; label: string; match: (s: CampaignStatus) => boolean }> = [
  { key: "curso", label: "En curso", match: (s) => s === "activa" || s === "programada" },
  { key: "terminadas", label: "Terminadas", match: (s) => s === "terminada" },
  { key: "archivadas", label: "Archivadas", match: (s) => s === "archivada" },
  { key: "todas", label: "Todas", match: () => true },
];
const KNOWN_CHANNELS = new Set(["whatsapp", "instagram", "facebook", "tiktok", "email"]);

export default function Campanas({ campaigns, massStatus, clinicName, canManage, headless = false }: { campaigns: CampaignDto[]; massStatus: MassStatus | null; clinicName: string; canManage: boolean; /** Dentro de la pestaña «Publicaciones»: sin título (lo pone CampanasHub). */ headless?: boolean }) {
  const today = todayChile();
  const [filter, setFilter] = useState<Filter>("curso");
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const withStatus = useMemo(() => campaigns.map((c) => ({ c, status: campaignStatus(c, today) })), [campaigns, today]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, withStatus.filter((x) => f.match(x.status)).length])) as Record<Filter, number>, [withStatus]);
  const shown = withStatus.filter((x) => FILTERS.find((f) => f.key === filter)!.match(x.status) && (!q.trim() || `${x.c.name} ${x.c.goal}`.toLowerCase().includes(q.trim().toLowerCase())));
  // La campaña abierta se lee de las que vienen del servidor (así el detalle se actualiza al guardar).
  const open = panel.id ? campaigns.find((c) => c.id === panel.id) ?? null : null;

  // Cifras de lo que no está archivado.
  const live = withStatus.filter((x) => x.status !== "archivada").map((x) => x.c);
  const totals = live.reduce(
    (a, c) => ({ views: a.views + c.stats.views, reg: a.reg + c.stats.registrations, patients: a.patients + c.stats.newPatients, budget: a.budget + (c.stats.newPatients ? c.budget ?? 0 : 0) }),
    { views: 0, reg: 0, patients: 0, budget: 0 },
  );

  return (
    <div className="flex flex-col gap-4">
      <header className={headless ? "flex flex-wrap items-center justify-end gap-2" : "zs-in flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-slate-200/80 pb-3"}>
        <div className={headless ? "hidden" : "min-w-0"}>
          <h1 className="font-display text-[24px] font-bold leading-tight tracking-[-0.5px] text-slate-900">Campañas</h1>
          <p className="mt-1 text-[13px] text-slate-500">
            <b className="font-semibold text-slate-800">
              <Odometer value={counts.curso} />
            </b>{" "}
            en curso · <b className="font-semibold text-slate-800">{totals.views.toLocaleString("es-CL")}</b> visitas · <b className="font-semibold text-slate-800">{totals.reg}</b> inscritos ·{" "}
            <b className="font-semibold text-slate-800">{totals.patients}</b> {totals.patients === 1 ? "paciente nuevo" : "pacientes nuevos"}
            {totals.patients && totals.budget ? <> · {money(totals.budget / totals.patients)} por paciente nuevo</> : null}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Link href="/eventos" className={btnClass("quiet", "sm", "!h-9")}>
            <CalendarHeart className="h-4 w-4" strokeWidth={1.9} /> Eventos y promociones
          </Link>
          {canManage ? (
            <button type="button" onClick={() => setPanel({ open: true, id: null })} className={btnClass("primary", "sm", "!h-9")}>
              <Plus className="h-4 w-4" strokeWidth={2.2} /> Nueva campaña
            </button>
          ) : null}
        </div>
      </header>

      <Toolbar filter={filter} onFilter={setFilter} counts={counts} q={q} onQ={setQ} />

      {shown.length ? (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map(({ c, status }, i) => (
            <li key={c.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
              <CampaignCard campaign={c} status={status} onOpen={() => setPanel({ open: true, id: c.id })} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-[18px] border border-dashed border-slate-300/70 px-6 py-14 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-mist text-accent-strong">
            <Megaphone className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <b className="font-display text-[16px] text-slate-900">{campaigns.length ? "Ninguna campaña en esta vista" : "Todavía no hay campañas"}</b>
          <p className="max-w-md text-[13.5px] text-slate-500">
            Una campaña agrupa eventos y promociones y mide qué funcionó: visitas, inscritos, asistentes y pacientes nuevos, por canal.
          </p>
          {canManage && !campaigns.length ? (
            <button type="button" onClick={() => setPanel({ open: true, id: null })} className={btnClass("primary", "sm", "!h-9")}>
              <Plus className="h-4 w-4" /> Nueva campaña
            </button>
          ) : null}
        </div>
      )}

      <CampaignPanel open={panel.open} campaign={open} massStatus={massStatus} clinicName={clinicName} canManage={canManage} onClose={() => setPanel({ open: false, id: null })} />
    </div>
  );
}

function Toolbar({ filter, onFilter, counts, q, onQ }: { filter: Filter; onFilter: (f: Filter) => void; counts: Record<Filter, number>; q: string; onQ: (v: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-filter="${filter}"]`);
    setMeasured(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, [filter, counts]);
  const pill = useLiquidBox(measured, true);
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
      <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[220px]">
        <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
        <input value={q} onChange={(e) => onQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onQ("")} placeholder="Buscar campaña" aria-label="Buscar campaña" className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-400" />
        {q ? (
          <button type="button" onClick={() => onQ("")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </label>
      <div ref={ref} role="group" aria-label="Estado" className="relative flex items-center gap-0.5">
        {pill ? (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(13,27,42,.12)] transition-[left,width] duration-[260ms] [transition-timing-function:cubic-bezier(.22,1,.36,1)]" style={{ left: pill.left, width: pill.width }} />
        ) : null}
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            data-filter={f.key}
            aria-pressed={filter === f.key}
            onClick={() => onFilter(f.key)}
            className={cn("relative z-[1] inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors duration-200", filter === f.key ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900")}
          >
            {f.label}
            <span className={cn("text-[12px] tabular-nums", filter === f.key ? "text-slate-500" : "text-slate-400")}>{counts[f.key]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function CampaignCard({ campaign: c, status, onOpen }: { campaign: CampaignDto; status: CampaignStatus; onOpen: () => void }) {
  const s = c.stats;
  const top = c.bySource.slice(0, 3);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex h-full w-full flex-col gap-3 rounded-[18px] border border-slate-200/70 bg-white p-4 text-left shadow-[0_1px_2px_rgba(13,27,42,.04)] outline-none transition-[box-shadow,border-color,transform] duration-200 [transition-timing-function:cubic-bezier(.22,1,.36,1)] hover:-translate-y-px hover:border-slate-300/80 hover:shadow-[0_14px_28px_-20px_rgba(13,27,42,.45)] focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-slate-900">{c.name}</span>
          <span className="block truncate text-[12.5px] text-slate-500">{c.goal || "Sin objetivo escrito"}</span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>
      </span>
      <span className="text-[12px] text-slate-500">
        {dateRange(c.startsOn, c.endsOn)} · {c.items.length} {c.items.length === 1 ? "publicación" : "publicaciones"}
        {c.budget ? ` · ${money(c.budget)}` : ""}
      </span>
      <Funnel
        steps={[
          { key: "views", label: "Visitas", value: s.views },
          { key: "cta", label: "Clics en Reservar", value: s.ctaClicks },
          { key: "reg", label: "Inscritos", value: s.registrations },
          { key: "att", label: "Asistieron", value: s.attended },
        ]}
      />
      <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[12px] text-slate-500">
        {top.length ? (
          top.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1">
              {KNOWN_CHANNELS.has(b.key) ? <ChannelIcon channel={b.key as LeadChannel} className="h-3 w-3" /> : null}
              {b.label} <b className="font-semibold tabular-nums text-slate-700">{b.views}</b>
            </span>
          ))
        ) : (
          <span>Sin visitas todavía</span>
        )}
        <span className="ml-auto tabular-nums">
          {s.newPatients ? (
            <b className="font-semibold text-success">
              {s.newPatients} {s.newPatients === 1 ? "paciente nuevo" : "pacientes nuevos"}
            </b>
          ) : (
            `${s.emailsSent} correos`
          )}
        </span>
      </span>
    </button>
  );
}
