"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Lock, Wallet } from "lucide-react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import { SkeletonRows, StatusPill, btnClass } from "@/presentation/ui/zs";
import { formatCLP } from "@/presentation/ui";
import { useClinicEvents } from "../useClinicEvents";
import { WidgetBody, WidgetEmpty, hhmm } from "./shared";

type Overview = {
  shift: { registerName: string; openedAt: string; holderName: string } | null;
  totals?: { income: number; expense: number; net: number; sales: number };
  expected?: Record<string, number>;
  movements?: Array<{ id: string; kind: string; amount: number; at: string; label: string; voided: boolean }>;
};

/** Caja: estado, saldo del día, últimos movimientos y accesos rápidos. */
export default function CashWidget({ options }: { options: WidgetOptions["cash"] }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/caja/turno", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setData(json.data);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useClinicEvents(["cash", "pos"], () => void load(), 60_000);

  if (error && !data) return <WidgetEmpty title="No pudimos cargar la caja"><button type="button" className="font-medium text-accent-deep underline" onClick={() => void load()}>Reintentar</button></WidgetEmpty>;
  if (!data) return <SkeletonRows rows={3} />;
  if (!data.shift) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <StatusPill tone="off">Cerrada</StatusPill>
        <p className="text-[13px] text-slate-500">Ábrela para empezar a cobrar.</p>
        <a href="/caja" className={btnClass("primary", "sm")}><Lock className="h-3.5 w-3.5" />Abrir caja</a>
      </div>
    );
  }
  const last = (data.movements ?? []).filter((m) => !m.voided).slice(0, options.movements);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[230px]">
          <StatusPill tone="ok">Abierta · {data.shift.holderName}</StatusPill>
          <b className="mt-1.5 block font-display text-[30px] font-bold leading-none tracking-[-1px] tabular-nums text-slate-900">{formatCLP(data.expected?.CASH ?? 0)}</b>
          <span className="mt-1 block text-[12.5px] text-slate-500">en efectivo · cobrado {formatCLP(data.totals?.income ?? 0)} en {data.totals?.sales ?? 0} {data.totals?.sales === 1 ? "cobro" : "cobros"}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <a href="/caja?nuevo=1" className={btnClass("primary", "sm", "!h-8 !px-3 !text-[13px]")}><Wallet className="h-3.5 w-3.5" />Cobrar</a>
          <a href="/caja" className={btnClass("quiet", "sm", "!h-8 !px-3 !text-[13px]")}><ArrowUpRight className="h-3.5 w-3.5" />Sacar dinero</a>
          <a href="/caja" className={btnClass("quiet", "sm", "!h-8 !px-3 !text-[13px]")}><Lock className="h-3.5 w-3.5" />Cerrar caja</a>
        </div>
      </div>
      {last.length ? (
        <WidgetBody>
          <ul className="flex flex-col">
            {last.map((m) => (
              <li key={`${m.kind}-${m.id}`} className="flex items-center gap-2.5 border-b border-[rgba(13,27,42,.07)] py-2 text-[13px] last:border-0">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${m.amount < 0 ? "bg-[var(--err-bg)] text-[#b91c1c]" : "bg-[var(--ok-bg)] text-accent-deep"}`}>
                  {m.amount < 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-900">{m.label}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-slate-500">{hhmm(m.at)}</span>
                <b className={`shrink-0 tabular-nums ${m.amount < 0 ? "text-[#b91c1c]" : "text-slate-900"}`}>{formatCLP(m.amount)}</b>
              </li>
            ))}
          </ul>
        </WidgetBody>
      ) : (
        <WidgetEmpty title="Todavía no hay movimientos en este turno" />
      )}
    </div>
  );
}
