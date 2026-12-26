"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Receipt, Wallet } from "lucide-react";
import { Badge, Button, Card, CardHeader, DateField, EmptyState, ErrorState, IconButton, KpiCard, Skeleton, Table, formatCLP } from "@/presentation/ui";
import { PageHead, View, btnClass } from "@/presentation/ui/zs";
import { chileTime } from "@/presentation/shell/format";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import type { CashDay } from "@/server/caja/CajaService";

type Movement = CashDay["movements"][number];

const KIND: Record<Movement["kind"], { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  charge: { label: "Cobro", tone: "success" },
  income: { label: "Otro ingreso", tone: "success" },
  refund: { label: "Devolución", tone: "warning" },
  expense: { label: "Gasto", tone: "danger" },
  withdrawal: { label: "Se sacó dinero", tone: "neutral" },
};

function closingText(c: CashDay["closings"][number]) {
  if (!c.closedAt) return "Sigue abierta";
  if (c.difference === null || c.difference === 0) return c.difference === 0 ? "Cuadró" : "Cerrada";
  return `${c.difference > 0 ? "Sobraron" : "Faltaron"} ${formatCLP(Math.abs(c.difference))}`;
}

/** Historial de caja: un día a la vez, con lo que entró, lo que salió y cómo se cerró. Solo para mirar. */
export default function CashHistory() {
  const today = chileDateString(new Date());
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<CashDay | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setDay(null);
    setFailed(false);
    fetch(`/api/caja/dia?fecha=${date}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error();
        if (live) setDay(json.data);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [date, attempt]);

  return (
    <View label="Historial de caja">
      <PageHead title="Historial" accent="de caja" lead="Elige un día y mira lo que entró, lo que salió y cómo se cerró." actions={<a href="/caja" className={btnClass("quiet")}><Wallet className="h-4 w-4" aria-hidden />Ir a Caja</a>} />

      <div className="flex flex-wrap items-center gap-2">
        <IconButton icon={ChevronLeft} label="Día anterior" onClick={() => setDate(addDaysToDateString(date, -1))} />
        <DateField value={date} onChange={(v) => v && setDate(v)} max={today} allowClear={false} aria-label="Día" className="w-[230px]" />
        <IconButton icon={ChevronRight} label="Día siguiente" onClick={() => setDate(addDaysToDateString(date, 1))} disabled={date >= today} />
        {date !== today ? <Button size="sm" variant="ghost" onClick={() => setDate(today)}>Hoy</Button> : null}
      </div>

      {failed ? (
        <Card><ErrorState title="No pudimos abrir ese día" onRetry={() => setAttempt((n) => n + 1)} /></Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {!day ? (
              Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
            ) : (
              <>
                <KpiCard highlight label="Entró" value={day.totals.income} format={formatCLP} icon={ArrowDownLeft} />
                <KpiCard label="Salió en gastos" value={day.totals.expense} format={formatCLP} icon={ArrowUpRight} />
                <KpiCard label="Quedó" value={day.totals.net} format={formatCLP} icon={Wallet} />
                <KpiCard label="Cobros" value={day.totals.charges} icon={Receipt} />
              </>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Cómo pagaron" />
              {!day ? (
                <Skeleton className="h-24" />
              ) : day.byMethod.length ? (
                <dl className="space-y-2">
                  {day.byMethod.map((m) => (
                    <div key={m.name} className="flex items-center justify-between gap-3 text-[15px]">
                      <dt className="text-ink-2">{m.name}</dt>
                      <dd className="font-semibold tabular-nums text-ink">{formatCLP(m.total)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-[15px] text-ink-2">{day.isToday ? "Todavía no hay cobros hoy." : "Ese día no hubo cobros."}</p>
              )}
            </Card>
            <Card>
              <CardHeader title="Cómo se cerró" />
              {!day ? (
                <Skeleton className="h-24" />
              ) : day.closings.length ? (
                <ul className="space-y-3">
                  {day.closings.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-[15px]">
                      <span className="min-w-0">
                        <b className="font-semibold text-ink">{c.register}</b>
                        <span className="block text-ink-2">
                          {c.closedAt ? `La cerró ${c.by || "el equipo"} a las ${chileTime(c.closedAt)}` : `La tiene ${c.by || "el equipo"}`}
                        </span>
                        {c.note ? <span className="block text-ink-2">«{c.note}»</span> : null}
                      </span>
                      <Badge tone={!c.closedAt ? "neutral" : c.difference ? "warning" : "success"}>{closingText(c)}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[15px] text-ink-2">{day.isToday ? "Hoy no se ha abierto la caja." : "Ese día no se abrió la caja."}</p>
              )}
            </Card>
          </div>

          <section aria-labelledby="movimientos">
            <h2 id="movimientos" className="mb-3 font-display text-lg font-bold text-ink">Movimientos</h2>
            <Table<Movement>
              caption="Movimientos de caja del día"
              status={day ? "ready" : "loading"}
              rows={day?.movements ?? []}
              rowKey={(r) => `${r.kind}-${r.id}`}
              empty={<EmptyState compact icon={Receipt} title={day?.isToday ? "Todavía no hay movimientos hoy" : "Ese día no hubo movimientos"} />}
              columns={[
                { key: "hora", header: "Hora", render: (r) => <span className="tabular-nums">{chileTime(r.at)}</span> },
                { key: "tipo", header: "Qué fue", render: (r) => <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge> },
                { key: "detalle", header: "Detalle", render: (r) => <span><span className="font-medium">{r.title}</span>{r.detail ? <span className="block text-[13.5px] text-ink-2">{r.detail}</span> : null}</span> },
                { key: "medio", header: "Medio", hideOnMobile: true, render: (r) => r.method },
                { key: "quien", header: "Quién", hideOnMobile: true, render: (r) => r.by ?? <span className="text-ink-3">—</span> },
                { key: "monto", header: "Monto", align: "right", render: (r) => <span className={r.amount < 0 ? "text-danger" : "text-ink"}>{formatCLP(r.amount)}</span> },
              ]}
            />
          </section>
        </>
      )}
    </View>
  );
}
