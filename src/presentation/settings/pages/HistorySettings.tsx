"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Search, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { ACTION_LABEL, AUDIT_MODULES, MODULE_LABEL, groupRepeated, readableSummary, type AuditRow } from "@/lib/audit/catalog";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { Badge, Button, DateField, EmptyState, Field, Input, Select, cn } from "@/presentation/ui";
import { Banner, SettingCard, SettingPage, SettingWait, ToggleRow, linkButton, request } from "../kit";

type Filters = { usuario: string; modulo: string; accion: string; desde: string; hasta: string; q: string; seguridad: boolean };
const EMPTY: Filters = { usuario: "", modulo: "", accion: "", desde: "", hasta: "", q: "", seguridad: false };
type Reply = { rows?: AuditRow[]; hasMore?: boolean; actors?: { id: string; name: string }[] | null; keyStatus?: "ok" | "rotating" | "mismatch" | "missing" | "invalid" };

const time = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const longDay = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" });

const PERIODS = [
  { value: "", label: "Siempre" },
  { value: "hoy", label: "Hoy" },
  { value: "7", label: "Últimos 7 días" },
  { value: "30", label: "Últimos 30 días" },
  { value: "otro", label: "Elegir fechas" },
];

function query(f: Filters, extra: Record<string, string> = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (typeof v === "string" ? v.trim() : v) qs.set(k, v === true ? "1" : String(v).trim());
  for (const [k, v] of Object.entries(extra)) qs.set(k, v);
  return `/api/configuracion/historial?${qs}`;
}
function dayName(iso: string) {
  const day = chileDateString(new Date(iso));
  const today = chileDateString(new Date());
  if (day === today) return "Hoy";
  if (day === addDaysToDateString(today, -1)) return "Ayer";
  const text = longDay.format(new Date(iso));
  return text.charAt(0).toUpperCase() + text.slice(1) + (day.slice(0, 4) === today.slice(0, 4) ? "" : ` de ${day.slice(0, 4)}`);
}

/** Equipo y seguridad › Historial: quién hizo qué, y cuándo. Solo se lee. */
export default function HistorySettings() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("");
  const [more, setMore] = useState(false);
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [actors, setActors] = useState<{ id: string; name: string }[]>([]);
  const [broken, setBroken] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async (f: Filters, offset: number, alive: () => boolean = () => true) => {
    if (!offset) setRows(null);
    setError(null);
    const res = await request<Reply>(query(f, { offset: String(offset) }));
    if (!alive()) return;
    if (!res.ok) return setError(res.error);
    setRows((r) => [...(offset ? (r ?? []) : []), ...(res.data.rows ?? [])]);
    setHasMore(Boolean(res.data.hasMore));
    if (res.data.actors) setActors(res.data.actors);
    const key = res.data.keyStatus;
    setBroken(key && key !== "ok" && key !== "rotating" ? key : null);
  }, []);
  useEffect(() => {
    let alive = true;
    void load(filters, 0, () => alive);
    return () => {
      alive = false;
    };
  }, [filters, load]);

  function pickPeriod(value: string) {
    setPeriod(value);
    const today = chileDateString(new Date());
    if (value === "otro") return set({ desde: filters.desde || addDaysToDateString(today, -7), hasta: filters.hasta || today });
    set({ desde: value === "" ? "" : value === "hoy" ? today : addDaysToDateString(today, 1 - Number(value)), hasta: "" });
  }
  const days = useMemo(() => {
    const out: { day: string; items: AuditRow[] }[] = [];
    for (const r of rows ?? []) {
      const day = dayName(r.at);
      if (out[out.length - 1]?.day === day) out[out.length - 1].items.push(r);
      else out.push({ day, items: [r] });
    }
    return out;
  }, [rows]);
  const filtered = Boolean(filters.usuario || filters.modulo || filters.accion || filters.desde || filters.hasta || filters.q || filters.seguridad);
  const extra = [filters.modulo, filters.accion, filters.seguridad].filter(Boolean).length;

  return (
    <SettingPage id="history" lead="Quién hizo qué, y cuándo. Se anota solo y nadie lo puede borrar." actions={<a href={query(filters, { formato: "csv" })} className={linkButton()}><Download className="h-[18px] w-[18px]" aria-hidden /> Descargar</a>}>
      {broken ? (
        <Banner tone="danger" action={<a className={linkButton()} href="mailto:hola@zensya.cl">Escribir a Zensya</a>}>
          <b>La ficha clínica no está guardando datos.</b> Avísanos ahora para arreglarlo. Código para soporte: CLINICAL_DATA_KEY {broken}.
        </Banner>
      ) : null}
      <SettingCard>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <Input aria-label="Buscar" placeholder="Buscar un nombre o algo que pasó" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pl-10" />
          </span>
          <Select ariaLabel="Persona" value={filters.usuario} onChange={(usuario) => set({ usuario })} searchable={actors.length > 8} options={[{ value: "", label: "Todo el equipo" }, ...actors.map((a) => ({ value: a.id, label: a.name }))]} />
          <Select ariaLabel="Cuándo" value={period} onChange={pickPeriod} searchable={false} options={PERIODS} />
        </div>
        {period === "otro" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Desde"><DateField value={filters.desde} onChange={(desde) => set({ desde })} /></Field>
            <Field label="Hasta"><DateField value={filters.hasta} onChange={(hasta) => set({ hasta })} /></Field>
          </div>
        ) : null}
        {more ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="En qué parte de Zensya"><Select ariaLabel="En qué parte de Zensya" value={filters.modulo} onChange={(modulo) => set({ modulo, accion: "" })} searchable={false} options={[{ value: "", label: "En todas" }, ...AUDIT_MODULES.map((m) => ({ value: m as string, label: MODULE_LABEL[m] }))]} /></Field>
              <Field label="Qué hizo"><Select ariaLabel="Qué hizo" value={filters.accion} onChange={(accion) => set({ accion })} searchable options={[{ value: "", label: "Cualquier cosa" }, ...Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label }))]} /></Field>
            </div>
            <ToggleRow title="Solo lo de seguridad" hint="Entradas raras, claves equivocadas, permisos y descargas." checked={filters.seguridad} onChange={(seguridad) => set({ seguridad })} />
          </>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" icon={SlidersHorizontal} aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Menos filtros" : extra ? `Más filtros (${extra})` : "Más filtros"}</Button>
          {filtered ? <Button variant="ghost" onClick={() => { setSearch(""); setPeriod(""); setFilters(EMPTY); }}>Quitar filtros</Button> : null}
        </div>
      </SettingCard>

      {!rows ? <SettingWait error={error} onRetry={() => void load(filters, 0)} shape="list" /> : null}
      {rows && !rows.length ? <SettingCard><EmptyState title={filtered ? "No hay nada con esos filtros" : "Todavía no hay actividad"} description={filtered ? "Prueba con otra persona u otra fecha." : "Aquí aparecerá lo que haga tu equipo."} /></SettingCard> : null}
      {days.map((d) => (
        <SettingCard key={d.day} title={d.day}>
          <ul className="-my-2 flex flex-col divide-y divide-slate-200/70">
            {groupRepeated(d.items).map(({ row: r, times, first }) => {
              const alarm = r.security && (r.action === "login_failed" || r.action === "new_device" || r.action === "export_denied");
              return (
                <li key={r.id}>
                  <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-start gap-4 rounded-xl py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-accent/40">
                    <span className="w-11 shrink-0 pt-px text-[14px] tabular-nums text-ink-2">{time.format(new Date(r.at))}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-relaxed text-ink"><b className="font-semibold">{r.actorName}</b> · {readableSummary(r.summary)}{times > 1 ? <span className="text-ink-2"> · {times} veces</span> : null}</span>
                      {open === r.id ? <span className="mt-1 block text-[14px] text-ink-2">{[times > 1 ? `Desde las ${time.format(new Date(first.at))}` : null, r.actionLabel, r.module ? MODULE_LABEL[r.module] : null, r.device, r.ip ? `Internet ${r.ip}` : null].filter(Boolean).join(" · ")}</span> : null}
                    </span>
                    {alarm ? <Badge tone="warning" className={cn("mt-0.5 shrink-0")}><ShieldAlert className="mr-1 inline h-3.5 w-3.5" aria-hidden />Revisar</Badge> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </SettingCard>
      ))}
      {rows?.length && error ? <Banner tone="danger">{error}</Banner> : null}
      {rows && hasMore ? <Button variant="secondary" className="self-center" loading={busy} onClick={async () => { setBusy(true); await load(filters, rows.length); setBusy(false); }}>Ver más</Button> : null}
    </SettingPage>
  );
}
