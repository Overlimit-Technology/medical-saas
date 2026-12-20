"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CreditCard, Loader2, ReceiptText } from "lucide-react";
import { PLANS, PLAN_KEYS, ESENCIAL_MAX_PROFESSIONALS, type PlanKey } from "@/lib/plans/catalog";
import { useConfirm } from "@/presentation/common/dialogs";
import { StatusPill, btnClass, zs } from "@/presentation/ui/zs";

type Line = { kind: string; label: string; netClp: number };
type Charge = {
  id: string;
  period: string;
  kind: string;
  planName: string | null;
  amount: number;
  net: number;
  iva: number;
  lines: Line[];
  dueDay: string;
  status: "PENDING" | "PAID" | "OVERDUE" | "VOID";
  paidAt: string | null;
  lastError: string | null;
  payments: Array<{ id: string; amount: number; paidAt: string; method: string }>;
};
type Overview = {
  planKey: PlanKey;
  pending: { planKey: PlanKey | null; from: string | null } | null;
  status: string;
  readOnly: boolean;
  billingDay: number;
  nextDue: string;
  nextFee: { lines: Line[]; net: number; iva: number; total: number };
  nextIsEntry: boolean;
  card: { brand: string | null; last4: string } | null;
  method: string | null;
  cardMode: "real" | "simulado";
  charges: Charge[];
};

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const dmy = (d: string) => d.split("-").reverse().join("-");
const STATUS: Record<Charge["status"], { label: string; tone: "ok" | "warn" | "err" | "info" }> = {
  PENDING: { label: "Pendiente", tone: "info" },
  PAID: { label: "Pagado", tone: "ok" },
  OVERDUE: { label: "Atrasado", tone: "err" },
  VOID: { label: "Anulado", tone: "warn" },
};
const KIND: Record<string, string> = { MONTHLY: "Cuota mensual", ENTRY: "Primer mes", PRORATION: "Cambio de plan" };

/** 3.5 · Cuota, tarjeta, cambio de plan e historial de cobros de la sede (solo ADMIN). */
export default function SubscriptionBilling() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const confirm = useConfirm();
  const params = useSearchParams();

  const load = useCallback(() => {
    fetch("/api/billing/overview", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setData(j as Overview) : setError(j.error ?? "No se pudo cargar la facturación.")))
      .catch(() => setError("No se pudo cargar la facturación."));
  }, []);
  useEffect(() => {
    load();
    const t = params.get("tarjeta");
    if (t) setMsg({ tone: t === "ok" ? "ok" : "err", text: params.get("msg") ?? (t === "ok" ? "Tarjeta guardada." : "No se pudo registrar la tarjeta.") });
  }, [load, params]);

  const post = async (key: string, url: string, body?: unknown) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => null);
      if (!j?.ok) throw new Error(j?.error ?? "No se pudo completar.");
      return j;
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "No se pudo completar." });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const registerCard = async () => {
    const j = await post("card", "/api/billing/card");
    if (j?.url) window.location.href = j.url as string;
  };

  const choosePlan = async (key: PlanKey) => {
    if (!data) return;
    const from = PLANS[data.planKey];
    const to = PLANS[key];
    const up = to.priceClp > from.priceClp;
    const ok = await confirm({
      title: `Cambiar a ${to.name}`,
      message: up
        ? `El cambio rige de inmediato. Pagas la diferencia proporcional a los días que quedan hasta el ${dmy(data.nextDue)}, y desde ahí ${clp(to.priceClp)} + IVA al mes.`
        : `Sigues con ${from.name} hasta el ${dmy(data.nextDue)}. Desde ese cobro pasas a ${to.name} (${clp(to.priceClp)} + IVA al mes). Si en ${to.name} tienes más de lo que permite, no se borra nada: solo no podrás agregar más.`,
      confirmLabel: `Cambiar a ${to.name}`,
    });
    if (!ok) return;
    const j = await post(`plan-${key}`, "/api/billing/plan", { planKey: key });
    if (j) {
      setMsg({ tone: "ok", text: j.message as string });
      load();
    }
  };

  const pay = async (c: Charge) => {
    const j = await post(`pay-${c.id}`, `/api/billing/charges/${c.id}/pay`);
    if (j) {
      setMsg({ tone: "ok", text: j.message as string });
      load();
    }
  };

  if (error) return <p className="text-sm text-rose-700">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">Cargando facturación…</p>;
  const pendingName = data.pending?.planKey ? PLANS[data.pending.planKey].name : null;

  return (
    <>
      {msg ? (
        <p role={msg.tone === "err" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-sm ${msg.tone === "err" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}
        </p>
      ) : null}
      {data.readOnly ? (
        <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
          Tu cuenta está en <b>solo lectura</b> por un pago atrasado. Paga el cobro pendiente y se reactiva sola.
        </p>
      ) : null}

      <section className={`${zs.card} grid gap-5 lg:grid-cols-[1.4fr_1fr]`} aria-labelledby="proxima">
        <div>
          <h2 id="proxima" className="font-display text-[17px] font-bold text-slate-900">
            Próxima cuota · {dmy(data.nextDue)}
          </h2>
          {data.nextIsEntry ? <p className={`${zs.small} mt-1`}>Primer mes a precio de entrada.</p> : null}
          {pendingName ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
              Desde este cobro pasas a {pendingName}.{" "}
              <button type="button" className="font-semibold underline" disabled={busy !== null} onClick={() => void choosePlan(data.planKey)}>
                Seguir en {PLANS[data.planKey].name}
              </button>
            </p>
          ) : null}
          <ul className="mt-3 divide-y divide-slate-200/70 text-[14px]">
            {data.nextFee.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span className="text-slate-700">{l.label}</span>
                <span className="tabular-nums text-slate-900">{clp(l.netClp)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3 py-2 text-slate-600">
              <span>IVA (19 %)</span>
              <span className="tabular-nums">{clp(data.nextFee.iva)}</span>
            </li>
            <li className="flex justify-between gap-3 py-2 font-semibold text-slate-900">
              <span>Total</span>
              <span className="tabular-nums">{clp(data.nextFee.total)}</span>
            </li>
          </ul>
          <p className={`${zs.small} mt-2`}>Los mensajes de WhatsApp sobre el cupo se suman en la cuota del mes siguiente. Se cobra el día {data.billingDay} de cada mes.</p>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 font-display text-[15px] font-bold text-slate-900">
            <CreditCard className="h-4 w-4" aria-hidden /> Forma de pago
          </h3>
          {data.card ? (
            <p className="text-[14px] text-slate-700">
              {data.card.brand ?? "Tarjeta"} terminada en <b>{data.card.last4}</b>. Cada cuota se cobra sola el día de cobro.
            </p>
          ) : (
            <p className="text-[14px] text-slate-700">Sin tarjeta registrada. Puedes registrar una para el cobro automático o seguir pagando por transferencia.</p>
          )}
          <div>
            <button type="button" className={btnClass("navy")} disabled={busy !== null} onClick={() => void registerCard()}>
              {busy === "card" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {data.card ? "Cambiar tarjeta" : "Registrar tarjeta"}
            </button>
          </div>
          <p className={zs.small}>
            El registro se hace en la página segura de Flow: Zensya no ve ni guarda el número de la tarjeta.
            {data.cardMode === "simulado" ? " (Modo de prueba: no se hace ningún cargo real.)" : ""}
          </p>
          <p className={zs.small}>Para pagar por transferencia, escríbenos y registramos el pago.</p>
        </div>
      </section>

      <section className={zs.card} aria-labelledby="cambiar-plan">
        <h2 id="cambiar-plan" className="font-display text-[17px] font-bold text-slate-900">
          Cambiar de plan
        </h2>
        <p className={`${zs.small} mb-4 mt-1`}>Subir rige de inmediato y pagas solo la diferencia por los días que quedan. Bajar rige desde el próximo cobro.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PLAN_KEYS.map((k) => {
            const p = PLANS[k];
            const current = k === data.planKey;
            return (
              <div key={k} className={`flex flex-col gap-2 rounded-2xl border p-4 ${current ? "border-[#50C9D5] bg-[#50C9D5]/10" : "border-slate-200 bg-white/70"}`}>
                <p className="font-display text-[16px] font-bold text-slate-900">{p.name}</p>
                <p className="text-[14px] text-slate-700">
                  <b className="tabular-nums">{clp(p.priceClp)}</b> + IVA al mes
                </p>
                <p className={zs.small}>
                  {p.whatsappIncluded.toLocaleString("es-CL")} mensajes de WhatsApp
                  {k === "esencial" ? ` · hasta ${ESENCIAL_MAX_PROFESSIONALS} profesionales` : ""}
                </p>
                {current ? (
                  <StatusPill tone="ok">Tu plan</StatusPill>
                ) : (
                  <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void choosePlan(k)}>
                    {busy === `plan-${k}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {p.priceClp > PLANS[data.planKey].priceClp ? "Subir" : "Bajar"} a {p.name}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className={zs.card} aria-labelledby="historial">
        <h2 id="historial" className="flex items-center gap-2 font-display text-[17px] font-bold text-slate-900">
          <ReceiptText className="h-4 w-4" aria-hidden /> Historial de cobros
        </h2>
        {data.charges.length ? (
          <ul className="mt-3 divide-y divide-slate-200/70">
            {data.charges.map((c) => (
              <li key={c.id} className="py-3 text-[14px]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button type="button" className="min-w-0 text-left" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                    <span className="font-semibold text-slate-900">
                      {KIND[c.kind] ?? "Cobro"} · {c.period.slice(0, 7)}
                    </span>
                    <span className="block text-[12.5px] text-slate-500">
                      Vence el {dmy(c.dueDay)}
                      {c.lastError && c.status !== "PAID" ? ` · ${c.lastError}` : ""}
                    </span>
                  </button>
                  <span className="flex items-center gap-3">
                    <b className="tabular-nums">{clp(c.amount)}</b>
                    <StatusPill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</StatusPill>
                    {(c.status === "PENDING" || c.status === "OVERDUE") && data.card ? (
                      <button type="button" className={btnClass("primary", "sm")} disabled={busy !== null} onClick={() => void pay(c)}>
                        {busy === `pay-${c.id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Pagar
                      </button>
                    ) : null}
                    {c.payments.map((p) => (
                      <a key={p.id} className="text-[13px] font-semibold text-accent-strong underline" href={`/configuracion/plan/comprobante/${p.id}`} target="_blank" rel="noreferrer">
                        Comprobante
                      </a>
                    ))}
                  </span>
                </div>
                {open === c.id ? (
                  <ul className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700">
                    {c.lines.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3 py-0.5">
                        <span>{l.label}</span>
                        <span className="tabular-nums">{clp(l.netClp)}</span>
                      </li>
                    ))}
                    <li className="flex justify-between gap-3 py-0.5">
                      <span>IVA</span>
                      <span className="tabular-nums">{clp(c.iva)}</span>
                    </li>
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${zs.small} mt-2`}>Aún no hay cobros.</p>
        )}
      </section>
    </>
  );
}
