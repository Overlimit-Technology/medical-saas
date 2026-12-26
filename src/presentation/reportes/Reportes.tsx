"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, FileSpreadsheet, FileText, Image as ImageIcon, Info, Plug, SlidersHorizontal, Table2, X } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Field, IconButton, Input, KpiCard, SERVER_ERROR_TEXT, Select, SidePanel, Skeleton, cn, formatCLP, useToast } from "@/presentation/ui";
import { Loading, Notice, Segmented } from "@/presentation/ui/zs";
import { MoreMenu } from "@/presentation/ui/MoreMenu";
import { SeriesChart } from "@/presentation/dashboard/custom/charts";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { DIMENSIONS, DIMENSION_LABEL, shortDay, type Bar, type Dimension, type Finding } from "@/lib/reportes/panel";
import type { ListKind, ListRow, PanelData } from "@/server/reportes/PanelService";
import { downloadChart } from "./chartImage";

const AgreementsReport = dynamic(() => import("@/presentation/agreements/AgreementsReport"), { loading: () => <Loading /> });
const Expenses = dynamic(() => import("@/presentation/expenses/Expenses"), { loading: () => <Loading /> });
const CashFlow = dynamic(() => import("@/presentation/cashflow/CashFlow"), { loading: () => <Loading /> });

/**
 * Rediseño fase 5 · Reportes en una sola pantalla. Los filtros valen para todo; tocar una barra filtra el resto y
 * tocar una cifra abre la lista que la compone, al costado. Los filtros quedan en la dirección para poder compartirla.
 */

type Tab = "resumen" | "dinero" | "pacientes" | "agenda" | "equipo" | "insumos";
type Filters = { from: string; to: string } & Partial<Record<Dimension, string>>;
type Unit = "count" | "money";

const pct = (n: number) => `${n} %`;
const count = (n: number) => n.toLocaleString("es-CL");
const show = (n: number, unit: Unit) => (unit === "money" ? formatCLP(n) : count(n));

function presets(today: string) {
  const month = today.slice(0, 7);
  const lastEnd = addDaysToDateString(`${month}-01`, -1);
  return [
    { id: "7", label: "Últimos 7 días", from: addDaysToDateString(today, -6), to: today },
    { id: "30", label: "Últimos 30 días", from: addDaysToDateString(today, -29), to: today },
    { id: "mes", label: "Este mes", from: `${month}-01`, to: today },
    { id: "pasado", label: "Mes pasado", from: `${lastEnd.slice(0, 7)}-01`, to: lastEnd },
    { id: "90", label: "Últimos 90 días", from: addDaysToDateString(today, -89), to: today },
    { id: "365", label: "Último año", from: addDaysToDateString(today, -364), to: today },
  ];
}

function toQuery(f: Filters, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ from: f.from, to: f.to });
  for (const d of DIMENSIONS) if (f[d]) q.set(d, f[d]!);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

export default function Reportes() {
  const today = chileDateString(new Date());
  const [filters, setFilters] = useState<Filters | null>(null);
  const [tab, setTab] = useState<Tab>("resumen");
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<{ text: string; server: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [list, setList] = useState<ListKind | null>(null);
  const [custom, setCustom] = useState(false);
  const [moreFilters, setMoreFilters] = useState(false); // solo en el celular, para que las cifras queden a la vista
  const turn = useRef(0);

  // La dirección manda al entrar (enlaces compartidos y botón Atrás del navegador).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const f: Filters = { from: q.get("from") ?? addDaysToDateString(today, -29), to: q.get("to") ?? today };
    for (const d of DIMENSIONS) if (q.get(d)) f[d] = q.get(d)!;
    const t = q.get("ver");
    if (t && ["resumen", "dinero", "pacientes", "agenda", "equipo", "insumos"].includes(t)) setTab(t as Tab);
    setFilters(f);
    // Solo al entrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async (f: Filters) => {
    const mine = ++turn.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reportes/panel?${toQuery(f)}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (mine !== turn.current) return; // Llegó tarde: ya se pidió otra cosa.
      if (!res.ok || !json?.ok) setError({ text: json?.error ?? "", server: res.status >= 500 });
      else setData(json.data);
    } catch {
      if (mine === turn.current) setError({ text: "", server: false });
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (filters) void load(filters);
  }, [filters, load]);
  useEffect(() => {
    if (filters) window.history.replaceState(null, "", `?${toQuery(filters, tab === "resumen" ? {} : { ver: tab })}`);
  }, [filters, tab]);

  const setDim = (d: Dimension, v: string | undefined) => setFilters((f) => (f ? { ...f, [d]: v } : f));
  const toggle = (d: Dimension, id: string) => {
    const active = data?.filters[d] === id;
    setDim(d, active ? (d === "branch" ? "all" : undefined) : id);
  };

  if (!filters) return <Loading />;
  const ranges = presets(today).filter((r) => !data?.start || r.from >= data.start);
  const range = custom ? "otro" : ranges.find((r) => r.from === filters.from && r.to === filters.to)?.id ?? "otro";
  const active = data ? DIMENSIONS.filter((d) => data.filters[d] && !(d === "branch" && data.filters.branch === data.options.branch[0]?.id)) : [];
  const query = toQuery(filters);
  const file = (format: string, que?: string) => `/api/reportes/panel/exportar?${toQuery(filters, { formato: format, ...(que ? { que } : {}) })}`;
  const subtitle = data ? [`Del ${shortDay(data.filters.from)} al ${shortDay(data.filters.to)}`, ...DIMENSIONS.flatMap((d) => (data.filters[d] ? [data.options[d].find((o) => o.id === data.filters[d])?.label ?? ""] : []))].filter(Boolean).join(" · ") : "";

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Reportes</h1>
          <p className="mt-2 max-w-[640px] text-[15px] text-ink-2">Toca una barra para filtrar todo por ella. Toca una cifra para ver de qué se compone.</p>
        </div>
        <MoreMenu
          label="Descargar"
          items={[
            { label: "Excel", description: "Todo lo que ves, con el detalle", icon: FileSpreadsheet, href: file("xlsx") },
            { label: "PDF", description: "Con el logo de la clínica, para imprimir o enviar", icon: FileText, href: file("pdf") },
            { label: "Cobros en CSV", icon: Table2, href: file("csv", "income") },
            { label: "Citas en CSV", icon: Table2, href: file("csv", "visits") },
            { label: "Gastos en CSV", icon: Table2, href: file("csv", "expense") },
            ...(data?.can.admin ? [{ label: "Conectar con Power BI", description: "También Excel y Google Sheets, siempre al día", icon: Plug, href: "/configuracion/api#power-bi" }] : []),
          ]}
        />
      </header>

      <section aria-label="Filtros" className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Período">
          <Select
            value={range}
            onChange={(v) => {
              const r = ranges.find((x) => x.id === v);
              setCustom(!r);
              if (r) setFilters({ ...filters, from: r.from, to: r.to });
            }}
            options={[...ranges.map((r) => ({ value: r.id, label: r.label })), { value: "otro", label: "Elegir fechas" }]}
          />
        </Field>
        {DIMENSIONS.filter((d) => d !== "weekday" && (d !== "branch" || (data?.options.branch.length ?? 0) > 1)).map((d) => (
          <div key={d} className={moreFilters ? undefined : "max-sm:hidden"}>
          <Field label={DIMENSION_LABEL[d]}>
            <Select
              value={data?.filters[d] ?? (d === "branch" ? "all" : "")}
              onChange={(v) => setDim(d, v || undefined)}
              options={[{ value: d === "branch" ? "all" : "", label: d === "branch" ? "Todas" : "Todos" }, ...(data?.options[d] ?? []).map((o) => ({ value: o.id, label: o.label }))]}
            />
          </Field>
          </div>
        ))}
        <button type="button" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink sm:hidden">
          <SlidersHorizontal className="h-4 w-4" aria-hidden /> {moreFilters ? "Menos filtros" : "Más filtros"}
        </button>
      </section>
      {range === "otro" ? <RangeForm key={`${filters.from}${filters.to}`} from={filters.from} to={filters.to} min={data?.start ?? undefined} max={today} onApply={(from, to) => setFilters({ ...filters, from, to })} /> : null}
      {data?.start ? <p className="text-xs text-ink-3">Tu plan muestra los reportes desde el {shortDay(data.start)} de {data.start.slice(0, 4)}.</p> : null}

      {active.length ? (
        <div className="flex flex-wrap items-center gap-2" aria-label="Filtros puestos">
          {active.map((d) => (
            <button key={d} type="button" onClick={() => setDim(d, d === "branch" ? data!.options.branch[0].id : undefined)} className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 py-1.5 text-sm font-medium text-ink">
              {data!.options[d].find((o) => o.id === data!.filters[d])?.label ?? DIMENSION_LABEL[d]}
              <X className="h-3.5 w-3.5" aria-label="Quitar filtro" />
            </button>
          ))}
          <button type="button" onClick={() => setFilters({ from: filters.from, to: filters.to })} className="text-sm font-semibold text-accent-strong hover:underline">Quitar todos</button>
        </div>
      ) : null}

      <Segmented<Tab>
        label="Qué mirar"
        value={tab}
        onChange={setTab}
        items={[
          { id: "resumen", label: "Resumen" }, { id: "dinero", label: "Dinero" }, { id: "pacientes", label: "Pacientes" },
          { id: "agenda", label: "Agenda" }, { id: "equipo", label: "Equipo" }, { id: "insumos", label: "Insumos" },
        ]}
      />

      {error ? (
        <Card><ErrorState title="No pudimos calcular los reportes" description={error.text || (error.server ? SERVER_ERROR_TEXT : undefined)} onRetry={() => void load(filters)} /></Card>
      ) : !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)}</div>
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          {data.truncated ? <Notice>Son muchos datos para una sola vista y falta una parte. Elige un período más corto.</Notice> : null}
          <Body tab={tab} data={data} subtitle={subtitle} onList={setList} onToggle={toggle} onFilter={(f) => setFilters({ ...filters, ...f })} />
        </div>
      )}
      <DetailPanel kind={list} query={query} file={list ? file("csv", list) : ""} onClose={() => setList(null)} />
    </div>
  );
}

function RangeForm({ from, to, min, max, onApply }: { from: string; to: string; min?: string; max: string; onApply: (from: string, to: string) => void }) {
  const [v, setV] = useState({ from, to });
  const bad = !v.from || !v.to || v.from > v.to;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!bad) onApply(v.from, v.to); }}>
      <Field label="Desde"><Input type="date" value={v.from} min={min} max={max} onChange={(e) => setV({ ...v, from: e.target.value })} /></Field>
      <Field label="Hasta"><Input type="date" value={v.to} min={min} max={max} onChange={(e) => setV({ ...v, to: e.target.value })} /></Field>
      <Button type="submit" disabled={bad}>Ver estas fechas</Button>
    </form>
  );
}

type BodyProps = { data: PanelData; subtitle: string; onList: (k: ListKind) => void; onToggle: (d: Dimension, id: string) => void; onFilter: (f: Partial<Record<Dimension, string>>) => void };

function Body({ tab, ...p }: BodyProps & { tab: Tab }) {
  const { data, onList, onToggle, subtitle } = p;
  const { kpis: k, prev: v, bars: b } = data;
  const [money, setMoney] = useState<"cifras" | "convenios" | "gastos" | "flujo">("cifras");
  const cmp = "vs período anterior";
  const chart = (title: string, bars: Bar[], unit: Unit, dim?: Dimension, hint?: string) => (
    <Bars title={title} hint={hint} subtitle={subtitle} bars={bars} unit={unit} selected={dim ? data.filters[dim] : undefined} onPick={dim ? (id) => onToggle(dim, id) : undefined} />
  );
  const grid = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4";
  const two = "grid gap-5 lg:grid-cols-2";
  const branches = data.options.branch.length > 1 && (!data.filters.branch || b.incomeByBranch.length > 1);
  const income = <KpiCard highlight label="Ingresos" value={k.income} previous={v.income} format={formatCLP} comparisonLabel={cmp} onClick={() => onList("income")} />;
  const completed = <KpiCard label="Atenciones" value={k.completed} previous={v.completed} comparisonLabel={cmp} onClick={() => onList("completed")} />;
  const noShow = <KpiCard label="No vinieron" value={k.noShow} previous={v.noShow} lowerIsBetter comparisonLabel={k.noShowRate === null ? cmp : `· ${k.noShowRate} % de las citas`} onClick={() => onList("noShow")} />;
  const fresh = <KpiCard label="Pacientes nuevos" value={k.newPatients} previous={v.newPatients} comparisonLabel={cmp} onClick={() => onList("newPatients")} />;
  const debt = <KpiCard label="Por cobrar hoy" value={k.debt} format={formatCLP} hint="Todo lo pendiente, de cualquier fecha" onClick={() => onList("debt")} />;
  const expense = k.expense === null ? null : <KpiCard label="Gastos" value={k.expense} previous={v.expense} lowerIsBetter format={formatCLP} comparisonLabel={cmp} onClick={() => onList("expense")} />;
  const net = k.net === null ? null : <KpiCard label="Quedó" value={k.net} previous={v.net} format={formatCLP} comparisonLabel={cmp} />;
  const boxes = k.occupancy === null ? null : <KpiCard label="Uso de boxes" value={k.occupancy} previous={v.occupancy} format={pct} comparisonLabel={cmp} />;

  if (tab === "resumen")
    return (
      <>
        <Findings items={data.findings} {...p} />
        <div className={grid}>{income}{expense}{net}{debt}{completed}{noShow}{fresh}{boxes}</div>
        <Series title="Ingresos en el tiempo" points={data.series.income} unit="money" subtitle={subtitle} />
        <div className={two}>
          {branches ? chart("Ingresos por sede", b.incomeByBranch, "money", "branch") : null}
          {chart("Ingresos por profesional", b.incomeByDoctor, "money", "doctor")}
          {chart("Ingresos por tratamiento", b.incomeByTreatment, "money", "treatment")}
          {chart("Atenciones por cómo llegó", b.visitsByChannel, "count", "channel", "Por dónde se agendó la cita.")}
          {chart("No vinieron, por día", b.noShowByWeekday, "count", "weekday")}
        </div>
      </>
    );
  if (tab === "dinero") {
    const inside = [
      { id: "cifras" as const, label: "Cifras" },
      ...(data.can.receivables ? [{ id: "convenios" as const, label: "Cobros a convenios" }] : []),
      ...(data.can.expenses ? [{ id: "gastos" as const, label: "Pagos y gastos" }] : []),
      ...(data.can.flow ? [{ id: "flujo" as const, label: "Entradas y salidas" }] : []),
    ];
    return (
      <>
        {inside.length > 1 ? <Segmented label="Dentro de Dinero" value={money} onChange={setMoney} items={inside} /> : null}
        {money !== "cifras" ? <p className="text-sm text-ink-2">Esta vista es de la sede actual y tiene sus propias fechas.</p> : null}
        {money === "convenios" ? <AgreementsReport isAdmin={data.can.admin} /> : money === "gastos" ? <Expenses isAdmin={data.can.admin} /> : money === "flujo" ? <CashFlow /> : (
          <>
            <div className={grid}>{income}{expense}{net}{debt}<KpiCard label="Promedio por atención" value={k.ticket} previous={v.ticket} format={formatCLP} comparisonLabel={cmp} /></div>
            {k.expense === null ? <Notice>Los gastos son de toda la sede: no se reparten por profesional, tratamiento, convenio ni canal. Quita ese filtro para verlos.</Notice> : null}
            <Series title="Ingresos en el tiempo" points={data.series.income} unit="money" subtitle={subtitle} />
            <div className={two}>
              {chart("Por profesional", b.incomeByDoctor, "money", "doctor")}
              {chart("Por tratamiento", b.incomeByTreatment, "money", "treatment")}
              {chart("Por medio de pago", b.incomeByMethod, "money")}
              {chart("Por convenio", b.incomeByAgreement, "money", "agreement")}
              {branches ? chart("Por sede", b.incomeByBranch, "money", "branch") : null}
              {k.expense === null ? null : chart("Gastos por categoría", b.expenseByCategory, "money")}
            </div>
          </>
        )}
      </>
    );
  }
  if (tab === "pacientes")
    return (
      <>
        <div className={grid}>
          <KpiCard highlight label="Pacientes atendidos" value={k.patients} previous={v.patients} comparisonLabel={cmp} onClick={() => onList("patients")} />
          {fresh}
          <KpiCard label="Ya se habían atendido antes" value={k.returning} previous={v.returning} format={pct} comparisonLabel={cmp} />
        </div>
        <Series title="Pacientes nuevos en el tiempo" points={data.series.newPatients} unit="count" subtitle={subtitle} />
        <div className={two}>
          {chart("Nuevos, por cómo llegaron", b.newByChannel, "count", "channel")}
          {chart("Atenciones por tratamiento", b.visitsByTreatment, "count", "treatment", "Si una atención tuvo dos tratamientos, se reparte entre ambos.")}
          {chart("Atenciones por convenio", b.visitsByAgreement, "count", "agreement")}
        </div>
      </>
    );
  if (tab === "agenda")
    return (
      <>
        <div className={grid}>{completed}{noShow}<KpiCard label="Canceladas" value={k.cancelled} previous={v.cancelled} lowerIsBetter comparisonLabel={cmp} onClick={() => onList("cancelled")} />{boxes}</div>
        <Series title="Atenciones en el tiempo" points={data.series.visits} unit="count" subtitle={subtitle} />
        <div className={two}>
          {chart("Citas por día de la semana", b.visitsByWeekday, "count", "weekday")}
          {chart("Citas por hora", b.visitsByHour, "count")}
          {chart("No vinieron, por día", b.noShowByWeekday, "count", "weekday")}
          {chart("No vinieron, por profesional", b.noShowByDoctor, "count", "doctor")}
          {chart("Citas por box", b.visitsByBox, "count")}
        </div>
      </>
    );
  if (tab === "equipo")
    return (
      <Card>
        <h2 className="font-display text-lg font-bold text-ink">Cada profesional</h2>
        <p className="text-sm text-ink-2">Toca un nombre para ver todo Reportes solo con esa persona.</p>
        {data.doctors.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-3">{["Profesional", "Atenciones", "No vinieron", "Canceladas", "Cobrado", "Promedio"].map((h, i) => <th key={h} className={cn("py-2 font-semibold", i > 0 && "px-3 text-right")}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.doctors.map((d) => (
                  <tr key={d.id} className="border-t border-line">
                    <td className="py-2.5"><button type="button" aria-pressed={data.filters.doctor === d.id} onClick={() => onToggle("doctor", d.id)} className="text-left font-semibold text-ink hover:text-accent-strong hover:underline">{d.name}</button></td>
                    <td className="px-3 text-right tabular-nums text-ink">{count(d.completed)}</td>
                    <td className={cn("px-3 text-right tabular-nums", (d.noShowRate ?? 0) >= 20 ? "font-semibold text-danger" : "text-ink")}>{count(d.noShow)}{d.noShowRate === null ? "" : ` (${d.noShowRate} %)`}</td>
                    <td className="px-3 text-right tabular-nums text-ink">{count(d.cancelled)}</td>
                    <td className="px-3 text-right font-semibold tabular-nums text-ink">{formatCLP(d.income)}</td>
                    <td className="px-3 text-right tabular-nums text-ink">{d.ticket === null ? "—" : formatCLP(d.ticket)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState compact title="Sin citas en este período" />}
      </Card>
    );
  const s = data.supplies;
  if (!s) return <Card><EmptyState title="Inventario no está en tu plan" /></Card>;
  return (
    <>
      <div className={grid}>
        <KpiCard highlight label="Valor de lo que hay hoy" value={s.stockValue} format={formatCLP} />
        <KpiCard label="Comprado en el período" value={s.bought} format={formatCLP} />
        <KpiCard label="Usado en el período" value={s.used} format={formatCLP} />
      </div>
      <p className="text-sm text-ink-2">Los insumos se cruzan por sede y fechas.{s.withoutCost ? ` ${s.withoutCost === 1 ? "Hay 1 insumo" : `Hay ${s.withoutCost} insumos`} sin costo: no suman en estas cifras.` : ""}</p>
      <div className={two}>
        <Card>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-ink">Se están acabando</h2>
            {s.low.length ? <Link href="/inventario?ver=pedido" className="text-sm font-semibold text-accent-strong hover:underline">Hacer el pedido</Link> : null}
          </div>
          {s.low.length ? (
            <ul className="mt-2 divide-y divide-line">
              {s.low.map((x) => <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="font-medium text-ink">{x.name}</span><span className={x.level === "out" ? "font-semibold text-danger" : "text-ink-2"}>{x.text}</span></li>)}
            </ul>
          ) : <EmptyState compact title="No falta nada" />}
        </Card>
        {chart("En qué se fue el dinero", s.byProduct, "money")}
        {chart("Uso por tratamiento", s.byTreatment, "money", undefined, "Lo que se descuenta en cada atención.")}
      </div>
    </>
  );
}

const TONE = { warn: { icon: AlertTriangle, cls: "text-warning bg-warning-soft" }, good: { icon: CheckCircle2, cls: "text-success bg-success-soft" }, info: { icon: Info, cls: "text-ink-2 bg-surface-2" } };

function Findings({ items, onList, onFilter }: BodyProps & { items: Finding[] }) {
  return (
    <Card>
      <h2 className="font-display text-lg font-bold text-ink">Qué mirar hoy</h2>
      {items.length ? (
        <ul className="mt-2 divide-y divide-line">
          {items.map((f) => {
            const t = TONE[f.tone];
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", t.cls)}><t.icon className="h-4 w-4" aria-hidden /></span>
                <span className="min-w-[14rem] flex-1">
                  <span className="block text-sm font-semibold text-ink">{f.title}</span>
                  <span className="block text-sm text-ink-2">{f.cause}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {f.action?.list || f.action?.filter ? (
                    <Button size="sm" variant="ghost" onClick={() => { if (f.action?.filter) onFilter(f.action.filter); if (f.action?.list) onList(f.action.list as ListKind); }}>
                      {f.action.href ? "Ver cuáles" : f.action.label}
                    </Button>
                  ) : null}
                  {f.action?.href ? <Link href={f.action.href} className="inline-flex h-9 items-center rounded-full border border-line px-3.5 text-sm font-semibold text-ink hover:border-accent">{f.action.label}</Link> : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-2 text-sm text-ink-2">Nada fuera de lo normal en este período.</p>}
    </Card>
  );
}

function ChartHead({ title, hint, onImage }: { title: string; hint?: string; onImage?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        {hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
      </div>
      {onImage ? <IconButton icon={ImageIcon} label={`Descargar imagen: ${title}`} onClick={onImage} /> : null}
    </div>
  );
}

function Bars({ title, hint, subtitle, bars, unit, selected, onPick }: { title: string; hint?: string; subtitle: string; bars: Bar[]; unit: Unit; selected?: string; onPick?: (id: string) => void }) {
  const max = Math.max(1, ...bars.map((b) => Math.max(b.value, b.previous)));
  const any = bars.some((b) => b.value || b.previous);
  return (
    <Card>
      <ChartHead title={title} hint={hint} onImage={any ? () => downloadChart(title, subtitle, bars.map((b) => ({ label: b.label, value: b.value, text: show(b.value, unit) }))) : undefined} />
      {any ? (
        <ul className="mt-3 flex flex-col gap-1">
          {bars.map((b) => {
            const body = (
              <>
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-ink">{b.label}</span>
                  <span className="shrink-0 tabular-nums text-ink"><strong>{show(b.value, unit)}</strong>{b.previous ? <span className="text-xs text-ink-3"> antes {show(b.previous, unit)}</span> : null}</span>
                </span>
                <span aria-hidden className="mt-1 block h-2 rounded-full bg-surface-2"><span className="block h-2 rounded-full bg-accent transition-[width] duration-slow" style={{ width: `${Math.max(0, (b.value / max) * 100)}%` }} /></span>
              </>
            );
            return (
              <li key={b.id}>
                {onPick ? <button type="button" aria-pressed={selected === b.id} onClick={() => onPick(b.id)} className={cn("block w-full rounded-xl px-2 py-1.5 text-left transition hover:bg-surface-2", selected === b.id && "bg-accent-soft")}>{body}</button> : <div className="px-2 py-1.5">{body}</div>}
              </li>
            );
          })}
        </ul>
      ) : <EmptyState compact title="Sin datos en este período" />}
    </Card>
  );
}

function Series({ title, points, unit, subtitle }: { title: string; points: Array<{ label: string; value: number }>; unit: Unit; subtitle: string }) {
  const any = useMemo(() => points.some((p) => p.value), [points]);
  return (
    <Card>
      <ChartHead title={title} onImage={any ? () => downloadChart(title, subtitle, points.map((p) => ({ label: p.label, value: p.value, text: show(p.value, unit) }))) : undefined} />
      {any ? <div className="mt-3 h-[220px]"><SeriesChart points={points} unit={unit} type={points.length > 1 ? "area" : "bar"} /></div> : <EmptyState compact title="Sin datos en este período" />}
    </Card>
  );
}

type ListData = { label: string; rows: ListRow[]; total: number; amount: number | null };

function DetailPanel({ kind, query, file, onClose }: { kind: ListKind | null; query: string; file: string; onClose: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<ListData | null>(null);
  const failed = useRef(toast);
  failed.current = toast;
  useEffect(() => {
    if (!kind) return;
    let live = true;
    setData(null);
    fetch(`/api/reportes/panel/lista?${query}&que=${kind}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        if (j?.ok) setData(j);
        else throw new Error(j?.error);
      })
      .catch((e) => {
        if (!live) return;
        failed.current({ tone: "error", message: (e instanceof Error && e.message) || "No se pudo cargar el detalle." });
        onClose();
      });
    return () => {
      live = false;
    };
    // `onClose` cambia en cada dibujo y no cambia lo que se pide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, query]);
  return (
    <SidePanel
      open={Boolean(kind)}
      onClose={onClose}
      title={data?.label ?? "Detalle"}
      description={data ? `${count(data.total)} ${data.total === 1 ? "fila" : "filas"}${data.amount === null ? "" : ` · ${formatCLP(data.amount)}`}` : undefined}
      footer={data?.total ? <a href={file} download className="inline-flex h-10 items-center rounded-full border border-line px-4 text-sm font-semibold text-ink hover:border-accent">Descargar en CSV</a> : undefined}
    >
      {!data ? <Loading /> : data.rows.length === 0 ? <EmptyState compact title="No hay nada en esta lista" /> : (
        <>
          <ul className="divide-y divide-line">
            {data.rows.map((r) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                    <span className="block text-xs text-ink-2">{[shortDay(r.date), r.time, r.detail].filter(Boolean).join(" · ")}</span>
                  </span>
                  {r.amount !== null ? <span className={cn("shrink-0 text-sm font-semibold tabular-nums", r.amount < 0 ? "text-danger" : "text-ink")}>{formatCLP(r.amount)}</span> : null}
                  {r.href ? <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden /> : null}
                </>
              );
              return <li key={r.id}>{r.href ? <Link href={r.href} className="flex items-center gap-3 py-2.5 hover:bg-surface-2">{body}</Link> : <div className="flex items-center gap-3 py-2.5">{body}</div>}</li>;
            })}
          </ul>
          {data.total > data.rows.length ? <p className="mt-3 text-sm text-ink-2">Se muestran las {data.rows.length} más recientes. El CSV las trae todas.</p> : null}
        </>
      )}
    </SidePanel>
  );
}
