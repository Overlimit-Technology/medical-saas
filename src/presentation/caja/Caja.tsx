"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Lock, Receipt, Wallet } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, IconButton, KpiCard, Skeleton, Table, formatCLP } from "@/presentation/ui";
import { chileTime, longToday } from "@/presentation/shell/format";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { PAYMENT_METHOD_LABEL, type PaymentMethodKey } from "./methods";

type Movement = {
  id: string;
  recordedAt: string;
  status: "PENDING" | "PAID" | "WAIVED";
  amount: number;
  notes: string | null;
  method: PaymentMethodKey | null;
  patientName: string;
  treatmentName: string;
  movementType: "PAYMENT" | "INCOME" | "EXPENSE";
  userName: string | null;
};

type CajaDay = {
  businessDate: string;
  isToday: boolean;
  totals: { income: number; expense: number; net: number; paidCount: number };
  byMethod: Record<string, number>;
  movements: Movement[];
  pending: { id: string; startAt: string; patientName: string; doctorName: string; boxName: string; arrived: boolean; status: string }[];
  closure: {
    closedAt: string;
    closedByName: string;
    totalIncome: number;
    totalExpense: number;
    totalsByMethod: Record<string, number>;
    pendingCount: number;
    notes: string | null;
    changedSinceClosure: boolean;
  } | null;
};

const MOVEMENT_LABEL = { PAYMENT: "Cobro", INCOME: "Ingreso", EXPENSE: "Egreso" } as const;

export default function Caja() {
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [day, setDay] = useState<CajaDay | null>(null);
  // Día que se mira: null = hoy. Los días pasados son solo para consultar (historial).
  const [fecha, setFecha] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const res = await fetch(`/api/caja/dia${fecha ? `?fecha=${fecha}` : ""}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setDay(json.data);
      setStatus("ready");
    } catch {
      if (!silent) setStatus("error");
    }
  }, [fecha]);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "error") {
    return (
      <Card>
        <ErrorState title="No pudimos cargar la caja" onRetry={() => void load()} />
      </Card>
    );
  }

  const closure = day?.closure;
  const isToday = !fecha;
  const today = chileDateString(new Date());
  const shownDate = fecha ?? today;
  const goDay = (delta: number) => {
    const next = addDaysToDateString(shownDate, delta);
    setFecha(next >= today ? null : next);
  };
  const pastRaw = fecha ? new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const pastLabel = pastRaw.charAt(0).toUpperCase() + pastRaw.slice(1);
  const methodRows = day ? Object.entries(day.byMethod).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 animate-rise">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1">
            <IconButton icon={ChevronLeft} label="Día anterior" size="sm" onClick={() => goDay(-1)} />
            <p className="text-sm text-ink-2">{isToday ? longToday() : pastLabel}</p>
            <IconButton icon={ChevronRight} label="Día siguiente" size="sm" onClick={() => goDay(1)} disabled={isToday} />
            {!isToday ? <Button size="sm" variant="ghost" onClick={() => setFecha(null)}>Volver a hoy</Button> : null}
          </div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Historial anterior de caja</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            Lo que se cobró cada día con la caja diaria anterior y cómo quedó su cierre. Solo para consultar.
          </p>
        </div>
        <a href="/caja" className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-strong">
          <Wallet className="h-4 w-4" aria-hidden />
          Ir a Caja
        </a>
      </header>

      <div role="note" className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>Esta caja ya no recibe cobros, ingresos ni egresos. Todo lo nuevo se registra en Caja, con un turno abierto.</span>
      </div>

      {closure ? (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${closure.changedSinceClosure ? "border-warning/30 bg-warning-soft text-warning" : "border-success/30 bg-success-soft text-success"}`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1">
            Caja cerrada a las {chileTime(closure.closedAt)} por {closure.closedByName}: {formatCLP(closure.totalIncome - closure.totalExpense)}.
            {closure.changedSinceClosure ? " Hubo movimientos después del cierre." : ""}
          </span>
        </div>
      ) : !isToday && status === "ready" ? (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <CircleAlert className="h-5 w-5 shrink-0" aria-hidden />
          <span>Ese día no se cerró la caja.</span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {status === "loading" || !day ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard highlight label="Saldo del día" value={day.totals.net} format={formatCLP} icon={Wallet} />
            <KpiCard label="Cobrado" value={day.totals.income} format={formatCLP} icon={ArrowDownLeft} />
            <KpiCard label="Egresos" value={day.totals.expense} format={formatCLP} icon={ArrowUpRight} />
            <KpiCard label="Cobros" value={day.totals.paidCount} icon={Receipt} />
          </>
        )}
      </div>

      <div className="grid gap-6">
        <Card>
          <CardHeader title="Por medio de pago" description={isToday ? "Lo cobrado hoy." : "Lo cobrado ese día."} />
          {status === "loading" || !day ? (
            <Skeleton className="h-24" />
          ) : methodRows.length === 0 ? (
            <p className="text-sm text-ink-3">{isToday ? "Todavía no hay cobros hoy." : "Ese día no hubo cobros."}</p>
          ) : (
            <dl className="space-y-2">
              {methodRows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-ink-2">{PAYMENT_METHOD_LABEL[k as PaymentMethodKey] ?? PAYMENT_METHOD_LABEL.UNKNOWN}</dt>
                  <dd className="font-semibold tabular-nums text-ink">{formatCLP(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>

      <section aria-labelledby="movimientos">
        <h2 id="movimientos" className="mb-3 font-display text-lg font-bold text-ink">{isToday ? "Movimientos de hoy" : "Movimientos del día"}</h2>
        <Table<Movement>
          caption={isToday ? "Movimientos de caja de hoy" : "Movimientos de caja del día"}
          status={status === "loading" ? "loading" : "ready"}
          rows={day?.movements ?? []}
          rowKey={(r) => `${r.movementType}-${r.id}`}
          empty={<EmptyState compact icon={Receipt} title={isToday ? "Todavía no hay movimientos hoy" : "Ese día no hubo movimientos"} description="Los cobros, ingresos y egresos del día aparecen aquí." />}
          columns={[
            { key: "hora", header: "Hora", render: (r) => <span className="tabular-nums">{chileTime(r.recordedAt)}</span> },
            { key: "tipo", header: "Tipo", render: (r) => <Badge tone={r.movementType === "EXPENSE" ? "danger" : r.status === "PAID" ? "success" : "warning"}>{r.status === "PENDING" ? "Pendiente" : r.status === "WAIVED" ? "Exento" : MOVEMENT_LABEL[r.movementType]}</Badge> },
            { key: "detalle", header: "Detalle", render: (r) => (r.movementType === "PAYMENT" ? <span><span className="font-medium">{r.patientName}</span><span className="text-ink-3"> · {r.treatmentName}</span></span> : r.notes) },
            { key: "medio", header: "Medio", hideOnMobile: true, render: (r) => (r.method ? PAYMENT_METHOD_LABEL[r.method] : <span className="text-ink-3">—</span>) },
            { key: "quien", header: "Registró", hideOnMobile: true, render: (r) => r.userName ?? <span className="text-ink-3">—</span> },
            { key: "monto", header: "Monto", align: "right", render: (r) => <span className={r.amount < 0 ? "text-danger" : "text-ink"}>{formatCLP(r.amount)}</span> },
          ]}
        />
      </section>

    </div>
  );
}
