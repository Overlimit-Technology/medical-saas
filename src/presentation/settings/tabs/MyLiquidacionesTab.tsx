"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Coins, RefreshCw, Stethoscope, Wallet } from "lucide-react";
import type { MyPayroll } from "@/server/professional-payouts/PayrollService";
import { Badge, EmptyState, ErrorState, IconButton, SkeletonRows } from "@/presentation/ui";
import { formatCurrency } from "@/presentation/dashboard/shared";

const STATUS = {
  OPEN: { label: "En revisión", tone: "neutral", text: "Puede cambiar hasta que administración la apruebe." },
  APPROVED: { label: "Aprobada", tone: "accent", text: "Este es el monto final." },
  PAID: { label: "Pagada", tone: "success", text: "La clínica ya la marcó como pagada." },
} as const;

const thisMonth = (d = new Date()) => `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}`;

function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
}

const money = (n: number) => `${n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;

/** Lo que le corresponde a cada profesional en el mes, con la misma cuenta que revisa administración. */
export default function MyLiquidacionesTab() {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<MyPayroll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetch(`/api/professional-payouts/me?month=${target}`, { credentials: "include" }).then((r) => r.json());
      if (!json.ok) throw new Error(json.error);
      setData(json.data);
    } catch (err) {
      setError((err instanceof Error && err.message) || "No se pudo cargar tu liquidación.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month]);

  const l = data?.liquidation;
  const steps = l
    ? [
        { label: l.payMode === "SPLIT" ? "Tu parte de lo cobrado" : "Tus comisiones", value: l.commissionAmount },
        { label: "Bonos", value: l.bonusAmount },
        { label: "Descuentos", value: -l.deductionAmount },
        { label: "Retención del SII", value: -l.siiRetentionAmount },
        { label: "Anticipos que ya recibiste", value: -l.advanceAmount },
      ].filter((s) => s.value)
    : [];
  const status = data ? STATUS[data.status] : null;

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-3 rounded-[28px] border border-line bg-surface p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-ink">Mis liquidaciones</h3>
          <p className="text-sm text-ink-2">Lo que atendiste cada mes y lo que te corresponde.</p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="month"
            aria-label="Mes"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="h-10 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none focus:border-accent"
          />
          <IconButton icon={RefreshCw} label="Actualizar" onClick={() => void load(month)} disabled={loading} />
        </div>
      </section>

      {error ? (
        <ErrorState title="No se pudo cargar tu liquidación" description={error} onRetry={() => void load(month)} />
      ) : loading ? (
        <SkeletonRows rows={4} />
      ) : !data || !l || !status || (!l.grossAmount && !steps.length) ? (
        <EmptyState icon={Coins} title={`Todavía no hay nada por pagarte en ${monthLabel(month)}`} description="Aparece cuando se cobran tus atenciones del mes." />
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2 px-1 text-sm text-ink-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            {status.text}
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Figure label="Atenciones" value={data.sessionCount} icon={Stethoscope} />
            <Figure label="Cobrado" value={money(l.grossAmount)} icon={Coins} />
            <Figure label="Se queda la clínica" value={money(l.clinicRetentionAmount)} icon={Building2} />
            <Figure label="Para ti" value={money(l.payableAmount)} icon={Wallet} strong />
          </div>
          <section className="rounded-[28px] border border-line bg-surface px-5 py-4 shadow-sm">
            <h4 className="text-sm font-semibold text-ink">Cómo se llega a ese monto</h4>
            <dl className="mt-2 divide-y divide-line text-sm">
              {steps.map((s) => (
                <div key={s.label} className="flex justify-between gap-4 py-2 text-ink-2">
                  <dt>{s.label}</dt>
                  <dd className="tabular-nums">{money(s.value)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 py-2 font-semibold text-ink">
                <dt>Para ti</dt>
                <dd className="tabular-nums">{money(l.payableAmount)}</dd>
              </div>
            </dl>
          </section>
          {data.items.length ? (
            <section className="rounded-[28px] border border-line bg-surface px-5 py-4 shadow-sm">
              <h4 className="text-sm font-semibold text-ink">Lo que atendiste</h4>
              <ul className="mt-2 divide-y divide-line text-sm">
                {data.items.map((i) => (
                  <li key={i.name} className="flex items-baseline justify-between gap-4 py-2">
                    <span className="min-w-0 text-ink">
                      {i.name} <span className="text-ink-3">· {i.sessionCount} {i.sessionCount === 1 ? "vez" : "veces"}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-2">{money(i.grossAmount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function Figure({ label, value, icon: Icon, strong }: { label: string; value: string | number; icon: typeof Coins; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${strong ? "border-accent bg-accent-mist" : "border-line bg-surface"}`}>
      <p className="flex items-center gap-2 text-[13px] text-ink-2">
        <Icon className={`h-4 w-4 ${strong ? "text-accent-strong" : "text-ink-3"}`} aria-hidden />
        {label}
      </p>
      <p className={`mt-1.5 text-lg font-semibold tabular-nums ${strong ? "text-accent-strong" : "text-ink"}`}>{value}</p>
    </div>
  );
}
