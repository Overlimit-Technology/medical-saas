"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Globe, Loader2, Undo2 } from "lucide-react";
import { PageHead, View, btnClass } from "@/presentation/ui/zs";
import { PAYMENT_STATUS_LABEL, type PaymentStatus } from "@/lib/payments/rules";

type Row = {
  id: string;
  provider: string;
  purpose: string;
  status: PaymentStatus;
  amount: number;
  refundedAmount: number;
  title: string;
  patientName: string | null;
  createdAt: string;
  approvedAt: string | null;
  last4: string | null;
  methodDetail: string | null;
  refundable: number;
  refunds: Array<{ id: string; amount: number; status: string; reason: string; createdAt: string }>;
};
type Alert = { kind: string; paymentId: string; text: string };
type Data = { payments: Row[]; alerts: Alert[]; canRefund: boolean };

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const when = (iso: string) => new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TONE: Record<string, string> = { APPROVED: "text-emerald-700", PENDING: "text-amber-700", REFUNDED: "text-slate-500", PARTIALLY_REFUNDED: "text-slate-600" };

export default function OnlinePayments() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/payments", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Data & { ok: boolean; error?: string }) => (j.ok ? setData(j) : setError(j.error ?? "No se pudo cargar.")))
      .catch(() => setError("No se pudo cargar."));
  }, []);
  useEffect(load, [load]);

  const startRefund = (row: Row) => {
    setOpen(row.id);
    setAmount(String(row.refundable));
    setReason("");
    setError(null);
  };

  const refund = async (row: Row) => {
    const value = Number(amount);
    if (!Number.isInteger(value) || value <= 0 || value > row.refundable) return setError(`El monto va de $1 a ${clp(row.refundable)}.`);
    if (reason.trim().length < 3) return setError("Escribe el motivo de la devolución.");
    setBusy(row.id);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${encodeURIComponent(row.id)}/refund`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: value === row.refundable && row.refundedAmount === 0 ? null : value, reason: reason.trim() }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? "No se pudo devolver.");
      setNotice(`Devolución de ${clp(value)} hecha. Quedó registrada en la caja «Pagos en línea».`);
      setOpen(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo devolver.");
    } finally {
      setBusy(null);
    }
  };

  const review = async (paymentId: string) => {
    setBusy(paymentId);
    try {
      await fetch(`/api/payments/${encodeURIComponent(paymentId)}/review`, { method: "POST" });
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <View label="Pagos por internet">
      <PageHead
        tag="Caja"
        title="Pagos"
        accent="por internet"
        lead="Lo que pagaron los pacientes en el portal, la reserva online o la máquina. El dinero llega directo a la cuenta de la clínica."
        actions={
          <a className={btnClass("quiet")} href="/caja">
            Volver a caja
          </a>
        }
      />
      {notice ? <p role="status" className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">{notice}</p> : null}
      {error && !open ? <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p> : null}
      {data?.alerts.length ? (
        <section className="zs-glass flex flex-col gap-2 rounded-[24px] p-5" aria-labelledby="alerts-h">
          <h2 id="alerts-h" className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <AlertTriangle size={18} className="text-amber-600" aria-hidden /> Por revisar
          </h2>
          {data.alerts.map((a) => (
            <div key={`${a.kind}-${a.paymentId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
              <span>{a.text}</span>
              {data.canRefund ? (
                <span className="flex gap-2">
                  <button type="button" className={btnClass("quiet", "sm")} onClick={() => { const row = data.payments.find((p) => p.id === a.paymentId); if (row) startRefund(row); }}>
                    Devolver
                  </button>
                  <button type="button" className={btnClass("quiet", "sm")} disabled={busy === a.paymentId} onClick={() => void review(a.paymentId)}>
                    Marcar revisado
                  </button>
                </span>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
      {!data ? <p className="text-sm text-slate-500">Cargando…</p> : null}
      {data && !data.payments.length ? (
        <div className="zs-glass flex flex-col items-center gap-1.5 rounded-[24px] px-6 py-12 text-center">
          <Globe size={22} className="text-accent-strong" aria-hidden />
          <p className="font-display text-[17px] font-bold text-slate-900">Nadie ha pagado por internet</p>
          <p className="max-w-[460px] text-sm text-slate-600">Aquí verás los pagos de los últimos 60 días. Para recibirlos, conecta tu forma de cobro en Configuración › Pagos por internet.</p>
        </div>
      ) : null}
      {data?.payments.length ? (
        <div className="zs-glass overflow-x-auto rounded-[24px]">
          <table className="w-full text-left text-sm">
            <thead className="text-[12px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Paciente y concepto</th>
                <th className="px-4 py-3">Monto</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {data.payments.map((p) => (
                <tr key={p.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-600">{when(p.approvedAt ?? p.createdAt)}</td>
                  <td className="px-4 py-3">
                    <b className="text-slate-900">{p.patientName ?? "Sin paciente"}</b>
                    <div className="text-slate-600">
                      {p.title}
                      {p.purpose === "DEPOSIT" ? " · abono" : ""}
                      {p.last4 ? ` · tarjeta •••• ${p.last4}` : ""}
                    </div>
                    {p.refunds.map((f) => (
                      <div key={f.id} className="text-[12.5px] text-slate-500">
                        Devuelto {clp(f.amount)} el {when(f.createdAt)} · {f.reason}
                      </div>
                    ))}
                    {open === p.id ? (
                      <div className="mt-2 flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
                        <label className="flex items-center gap-2">
                          <span className="w-16 text-slate-600">Monto</span>
                          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))} inputMode="numeric" className="w-32 rounded-lg border border-slate-200 bg-white px-2 py-1.5 tabular-nums" aria-label="Monto a devolver" />
                          <span className="text-[12px] text-slate-500">máximo {clp(p.refundable)}</span>
                        </label>
                        <label className="flex items-center gap-2">
                          <span className="w-16 text-slate-600">Motivo</span>
                          <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 300))} className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5" placeholder="Ej.: pagó dos veces" aria-label="Motivo de la devolución" />
                        </label>
                        {error ? <p role="alert" className="text-[13px] text-rose-700">{error}</p> : null}
                        <div className="flex gap-2">
                          <button type="button" className={btnClass("navy", "sm")} disabled={busy === p.id} onClick={() => void refund(p)}>
                            {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Devolver {amount ? clp(Number(amount)) : ""}
                          </button>
                          <button type="button" className={btnClass("quiet", "sm")} onClick={() => setOpen(null)}>
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {clp(p.amount)}
                    {p.refundedAmount ? <div className="text-[12px] text-slate-500">devuelto {clp(p.refundedAmount)}</div> : null}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 ${TONE[p.status] ?? "text-slate-600"}`}>{PAYMENT_STATUS_LABEL[p.status] ?? p.status}</td>
                  <td className="px-4 py-3 text-right">
                    {data.canRefund && p.refundable > 0 && open !== p.id ? (
                      <button type="button" className={btnClass("quiet", "sm")} onClick={() => startRefund(p)}>
                        <Undo2 className="h-4 w-4" aria-hidden /> Devolver
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </View>
  );
}
