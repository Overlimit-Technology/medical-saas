"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { btnClass, zs } from "@/presentation/ui/zs";
import { usePrompt } from "@/presentation/common/dialogs";

type Payment = { id: string; amount: number; paidAt: string; method: string; reference: string | null; recordedByEmail: string };
type Charge = {
  id: string;
  clinic: { id: string; name: string; billingReadOnlyAt: string | null; cardLast4: string | null; billingMethod: string | null };
  period: string;
  kind: string;
  planName: string | null;
  amount: number;
  dueDay: string;
  status: "PENDING" | "PAID" | "OVERDUE" | "VOID";
  reminderCount: number;
  lastError: string | null;
  lines: Array<{ label: string; netClp: number }>;
  payments: Payment[];
};
type Clinic = { id: string; name: string; billingDay: number | null; billingMethod: string | null; billingStatus: string; billingReadOnlyAt: string | null };
type Data = {
  entryPriceClp: number | null;
  totals: Array<{ status: string; count: number; amount: number }>;
  clinics: Clinic[];
  charges: Charge[];
  audit: Array<{ id: string; createdAt: string; actorEmail: string; clinic: string | null; action: string; summary: string; note: string | null }>;
};

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const dmy = (d: string) => d.slice(0, 10).split("-").reverse().join("-");
const STATUS: Record<string, string> = { PENDING: "Pendiente", PAID: "Pagado", OVERDUE: "Atrasado", VOID: "Anulado" };
const STATUS_CLASS: Record<string, string> = { PENDING: "bg-sky-50 text-sky-800", PAID: "bg-emerald-50 text-emerald-800", OVERDUE: "bg-rose-50 text-rose-700", VOID: "bg-slate-100 text-slate-600" };
const METHOD: Record<string, string> = { TRANSFER: "Transferencia", CARD: "Tarjeta", CASH: "Efectivo", OTHER: "Otro" };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());

/** 3.5 · Cobranza del super-admin: cobros por clínica, pagos manuales, morosidad, precio de entrada y auditoría. */
export default function SubscriptionCollections() {
  const [data, setData] = useState<Data | null>(null);
  const [filter, setFilter] = useState<string>("OPEN");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<Charge | null>(null);
  const [pay, setPay] = useState({ amount: "", paidAt: today(), method: "TRANSFER", reference: "", note: "" });
  const [entry, setEntry] = useState("");
  const prompt = usePrompt();

  const load = useCallback(() => {
    fetch("/api/super-admin/billing", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) return setMsg({ tone: "err", text: j.error ?? "No se pudo cargar." });
        setData(j as Data);
        setEntry(j.entryPriceClp === null ? "" : String(j.entryPriceClp));
      })
      .catch(() => setMsg({ tone: "err", text: "No se pudo cargar." }));
  }, []);
  useEffect(load, [load]);

  const act = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/super-admin/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => null);
      if (!j?.ok) throw new Error(j?.error ?? "No se pudo completar.");
      setMsg({ tone: "ok", text: j.result ? `${ok} ${JSON.stringify(j.result)}` : ok });
      load();
      return true;
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "No se pudo completar." });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const shown = useMemo(() => (data?.charges ?? []).filter((c) => (filter === "ALL" ? true : filter === "OPEN" ? c.status === "PENDING" || c.status === "OVERDUE" : c.status === filter)), [data, filter]);

  if (!data) return <p className="text-sm text-slate-500">{msg?.text ?? "Cargando cobranza…"}</p>;
  const total = (s: string) => data.totals.find((t) => t.status === s);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-[26px] font-bold text-slate-900">Cobranza</h1>
        <p className="text-sm text-slate-600">Cuotas de las clínicas a Zensya: cargo automático con Flow, pagos por transferencia, morosidad y solo lectura.</p>
      </header>
      {msg ? (
        <p role={msg.tone === "err" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-sm ${msg.tone === "err" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-4">
        {(["PENDING", "OVERDUE", "PAID", "VOID"] as const).map((s) => (
          <div key={s} className={`${zs.card} !p-4`}>
            <p className={zs.label}>{STATUS[s]}</p>
            <p className="mt-1 font-display text-[20px] font-bold tabular-nums">{clp(total(s)?.amount ?? 0)}</p>
            <p className={zs.small}>{total(s)?.count ?? 0} cobros</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <button type="button" className={btnClass("navy", "sm")} disabled={busy !== null} onClick={() => void act("gen", { action: "generate" }, "Cobros generados.")}>
          {busy === "gen" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Generar cobros de hoy
        </button>
        <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void act("dun", { action: "dunning" }, "Morosidad revisada.")}>
          Revisar morosidad ahora
        </button>
        <label className="ml-auto flex items-end gap-2 text-sm">
          <span className="flex flex-col gap-1">
            <span className="text-slate-700">Primer mes de clínicas nuevas (neto)</span>
            <input className={`${zs.input} w-32 tabular-nums`} inputMode="numeric" value={entry} placeholder="Sin precio de entrada" onChange={(e) => setEntry(e.target.value.replace(/\D/g, "").slice(0, 7))} />
          </span>
          <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void act("entry", { action: "entry-price", entryPriceClp: entry === "" ? null : Number(entry) }, "Precio de entrada guardado.")}>
            Guardar
          </button>
        </label>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {[
          ["OPEN", "Por cobrar"],
          ["OVERDUE", "Atrasados"],
          ["PAID", "Pagados"],
          ["VOID", "Anulados"],
          ["ALL", "Todos"],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${filter === k ? "border-[#0d1b2a] bg-[#0d1b2a] text-white" : "border-slate-200 bg-white text-slate-700"}`}>
            {l}
          </button>
        ))}
      </div>

      <div className={`${zs.card} overflow-x-auto !p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="text-[12px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Clínica</th>
              <th className="px-4 py-3">Período</th>
              <th className="px-4 py-3">Vence</th>
              <th className="px-4 py-3 text-right">Monto</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.id} className="border-t border-slate-100 align-top">
                <td className="px-4 py-2.5">
                  <b className="text-slate-900">{c.clinic.name}</b>
                  <span className="block text-[12px] text-slate-500">
                    {c.planName ?? "—"} · {c.clinic.cardLast4 ? `tarjeta •••• ${c.clinic.cardLast4}` : METHOD[c.clinic.billingMethod ?? ""] ?? "sin forma de pago"}
                    {c.clinic.billingReadOnlyAt ? " · solo lectura" : ""}
                  </span>
                </td>
                <td className="px-4 py-2.5 tabular-nums">{c.period}</td>
                <td className="px-4 py-2.5 tabular-nums">{dmy(c.dueDay)}</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{clp(c.amount)}</td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${STATUS_CLASS[c.status]}`}>{STATUS[c.status]}</span>
                  {c.reminderCount ? <span className="block text-[12px] text-slate-500">{c.reminderCount} recordatorio{c.reminderCount === 1 ? "" : "s"}</span> : null}
                  {c.lastError && c.status !== "PAID" ? <span className="block text-[12px] text-rose-600">{c.lastError}</span> : null}
                  {c.payments.map((p) => (
                    <span key={p.id} className="block text-[12px] text-slate-500">
                      {clp(p.amount)} · {METHOD[p.method] ?? p.method} · {dmy(p.paidAt)} · {p.recordedByEmail}
                    </span>
                  ))}
                </td>
                <td className="px-4 py-2.5">
                  {c.status === "PENDING" || c.status === "OVERDUE" ? (
                    <span className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={btnClass("quiet", "sm")}
                        onClick={() => {
                          setPayFor(c);
                          setPay({ amount: String(Math.round(c.amount - c.payments.reduce((a, p) => a + p.amount, 0))), paidAt: today(), method: "TRANSFER", reference: "", note: "" });
                        }}
                      >
                        Registrar pago
                      </button>
                      <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void act(`rem-${c.id}`, { action: "remind", chargeId: c.id }, "Recordatorio enviado.")}>
                        Recordar
                      </button>
                      <button
                        type="button"
                        className={btnClass("quiet", "sm")}
                        disabled={busy !== null}
                        onClick={async () => {
                          const reason = await prompt({ title: `Anular cobro ${c.period} de ${c.clinic.name}`, label: "Motivo (queda en la auditoría)", confirmLabel: "Anular cobro" });
                          if (reason && reason.trim().length >= 3) void act(`void-${c.id}`, { action: "void", chargeId: c.id, reason }, "Cobro anulado.");
                        }}
                      >
                        Anular
                      </button>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
            {!shown.length ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  Sin cobros en esta vista.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {payFor ? (
        <section className={`${zs.card} flex flex-col gap-3`} aria-labelledby="pay-h">
          <h2 id="pay-h" className="font-display text-[17px] font-bold">
            Registrar pago · {payFor.clinic.name} · {payFor.period}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm">
              <span>Monto (con IVA)</span>
              <input className={`${zs.input} tabular-nums`} inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/\D/g, "") })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Fecha de pago</span>
              <input type="date" className={zs.input} value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Forma de pago</span>
              <select className={zs.input} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                {Object.entries(METHOD).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Referencia (n.º de transferencia)</span>
              <input className={zs.input} maxLength={120} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span>Nota</span>
              <input className={zs.input} maxLength={500} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className={btnClass("navy")}
              disabled={busy !== null || !pay.amount}
              onClick={() =>
                void act("pay", { action: "payment", chargeId: payFor.id, amount: Number(pay.amount), paidAt: pay.paidAt, method: pay.method, reference: pay.reference || null, note: pay.note || null }, "Pago registrado. La clínica recibe el comprobante y, si estaba en solo lectura, se reactiva.").then((ok) => ok && setPayFor(null))
              }
            >
              {busy === "pay" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Registrar pago
            </button>
            <button type="button" className={btnClass("quiet")} onClick={() => setPayFor(null)}>
              Cancelar
            </button>
          </div>
        </section>
      ) : null}

      <section className={zs.card} aria-labelledby="dias-h">
        <h2 id="dias-h" className="font-display text-[17px] font-bold">
          Día de cobro y forma de pago por clínica
        </h2>
        <ul className="mt-2 divide-y divide-slate-100">
          {data.clinics.map((c) => (
            <ClinicBillingRow key={c.id} clinic={c} disabled={busy !== null} onSave={(billingDay, billingMethod) => act(`cb-${c.id}`, { action: "clinic-billing", clinicId: c.id, billingDay, billingMethod }, `Guardado para ${c.name}.`)} />
          ))}
        </ul>
      </section>

      <section className={zs.card} aria-labelledby="audit-h">
        <h2 id="audit-h" className="font-display text-[17px] font-bold">
          Auditoría
        </h2>
        <ul className="mt-2 divide-y divide-slate-100 text-[13px]">
          {data.audit.map((a) => (
            <li key={a.id} className="py-2">
              <span className="tabular-nums text-slate-500">{new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(new Date(a.createdAt))}</span> · <b>{a.actorEmail}</b>
              {a.clinic ? ` · ${a.clinic}` : ""} · {a.summary}
              {a.note ? <span className="text-slate-500"> ({a.note})</span> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ClinicBillingRow({ clinic, disabled, onSave }: { clinic: Clinic; disabled: boolean; onSave: (day: number | null, method: string | null) => Promise<boolean> }) {
  const [day, setDay] = useState(clinic.billingDay ? String(clinic.billingDay) : "");
  const [method, setMethod] = useState(clinic.billingMethod ?? "");
  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-[12rem] flex-1 font-medium text-slate-900">{clinic.name}</span>
      <label className="flex items-center gap-1">
        Día
        <input className={`${zs.input} w-16 tabular-nums`} inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))} aria-label={`Día de cobro de ${clinic.name}`} />
      </label>
      <select className={zs.input} value={method} onChange={(e) => setMethod(e.target.value)} aria-label={`Forma de pago de ${clinic.name}`}>
        <option value="">Sin definir</option>
        {Object.entries(METHOD).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button type="button" className={btnClass("quiet", "sm")} disabled={disabled || (day !== "" && (Number(day) < 1 || Number(day) > 28))} onClick={() => void onSave(day ? Number(day) : null, method || null)}>
        Guardar
      </button>
    </li>
  );
}
