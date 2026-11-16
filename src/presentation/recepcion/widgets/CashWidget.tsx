"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Lock, Wallet } from "lucide-react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import { SkeletonRows, StatusPill, btnClass } from "@/presentation/ui/zs";
import { formatCLP } from "@/presentation/ui";
import { useClinicEvents } from "../useClinicEvents";
import { WidgetBody, WidgetEmpty, hhmm } from "./shared";

type Day = {
  totals: { income: number; expense: number; net: number; paidCount: number };
  movements: Array<{ id: string; movementType: "PAYMENT" | "INCOME" | "EXPENSE"; amount: number; recordedAt: string; patientName?: string | null; description?: string | null; status: string }>;
  pending: Array<{ id: string }>;
  closure: { closedAt: string } | null;
};

/** Caja: estado, saldo del día, últimos movimientos y accesos rápidos. */
export default function CashWidget({ options }: { options: WidgetOptions["cash"] }) {
  const [day, setDay] = useState<Day | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/caja/dia", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setDay(json.data);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useClinicEvents(["cash", "appointments", "waiting-room"], () => void load(), 60_000);

  if (error && !day) return <WidgetEmpty title="No pudimos cargar la caja"><button type="button" className="font-medium text-[#17656c] underline" onClick={() => void load()}>Reintentar</button></WidgetEmpty>;
  if (!day) return <SkeletonRows rows={3} />;
  const closed = Boolean(day.closure);
  const last = day.movements.filter((m) => m.status === "PAID").slice(0, options.movements);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-end justify-between gap-3">
        <div className="min-w-0">
          <StatusPill tone={closed ? "off" : "ok"}>{closed ? `Cerrada a las ${hhmm(day.closure!.closedAt)}` : "Abierta"}</StatusPill>
          <b className="mt-1.5 block font-display text-[30px] font-bold leading-none tracking-[-1px] tabular-nums text-slate-900">{formatCLP(day.totals.net)}</b>
          <span className="mt-1 block text-[12.5px] text-slate-500">{day.totals.paidCount} {day.totals.paidCount === 1 ? "cobro" : "cobros"} hoy{day.pending.length ? ` · ${day.pending.length} por cobrar` : ""}</span>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <a href="/caja#por-cobrar" className={btnClass("primary", "sm", "!h-8 !px-3 !text-[13px]")}><Wallet className="h-3.5 w-3.5" />Cobrar</a>
          <a href="/caja" className={btnClass("quiet", "sm", "!h-8 !px-3 !text-[13px]")}><ArrowUpRight className="h-3.5 w-3.5" />Egreso</a>
          <a href="/caja" className={btnClass("quiet", "sm", "!h-8 !px-3 !text-[13px]")}><Lock className="h-3.5 w-3.5" />Cerrar</a>
        </div>
      </div>
      {last.length ? (
        <WidgetBody>
          <ul className="flex flex-col">
            {last.map((m) => (
              <li key={`${m.movementType}-${m.id}`} className="flex items-center gap-2.5 border-b border-[rgba(13,27,42,.07)] py-2 text-[13px] last:border-0">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${m.amount < 0 ? "bg-[var(--err-bg)] text-[#b91c1c]" : "bg-[var(--ok-bg)] text-[#17656c]"}`}>
                  {m.amount < 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-900">{m.movementType === "PAYMENT" ? m.patientName ?? "Cobro" : m.description ?? (m.movementType === "EXPENSE" ? "Egreso" : "Ingreso")}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-slate-500">{hhmm(m.recordedAt)}</span>
                <b className={`shrink-0 tabular-nums ${m.amount < 0 ? "text-[#b91c1c]" : "text-slate-900"}`}>{formatCLP(m.amount)}</b>
              </li>
            ))}
          </ul>
        </WidgetBody>
      ) : (
        <WidgetEmpty title="Todavía no hay movimientos hoy" />
      )}
    </div>
  );
}
