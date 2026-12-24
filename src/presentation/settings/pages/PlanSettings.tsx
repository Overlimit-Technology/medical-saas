"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CreditCard } from "lucide-react";
import { FEATURES, PLANS, PLAN_KEYS, WHATSAPP_EXTRA_MESSAGE_CLP, type PlanKey } from "@/lib/plans/catalog";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Badge, Button, cn, formatCLP } from "@/presentation/ui";
import { Banner, SettingCard, SettingPage, SettingWait, ToggleRow, linkButton, request, useSetting } from "../kit";

type Meter = { label: string; used: number; limit: number | null; /** Con unidad propia (GB). */ text?: string; note?: string };
export type PlanInfo = { planName: string; current: PlanKey; grandfathered: boolean; status: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED"; trialEnd: string | null; price: string; meters: Meter[]; ai: string[] };

type Line = { kind: string; label: string; netClp: number };
type Charge = { id: string; period: string; kind: string; amount: number; iva: number; lines: Line[]; dueDay: string; status: "PENDING" | "PAID" | "OVERDUE" | "VOID"; lastError: string | null; payments: { id: string }[] };
type Overview = { planKey: PlanKey; pending: { planKey: PlanKey | null } | null; readOnly: boolean; nextDue: string; nextFee: { lines: Line[]; iva: number; total: number }; nextIsEntry: boolean; card: { brand: string | null; last4: string } | null; cardMode: "real" | "simulado"; charges: Charge[] };
type WhatsApp = { sent: number; included: number; overage: number; overageEnabled: boolean; overageChargeClp: number; canEdit: boolean };

const STATUS = { TRIAL: ["En prueba", "accent"], ACTIVE: ["Al día", "success"], PAST_DUE: ["Falta un pago", "warning"], CANCELED: ["Cancelado", "danger"] } as const;
const CHARGE = { PENDING: ["Por pagar", "neutral"], PAID: ["Pagado", "success"], OVERDUE: ["Atrasado", "danger"], VOID: ["Anulado", "neutral"] } as const;
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const month = (iso: string) => {
  const text = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 7)}-15T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const many = (n: number | null, one: string, more: string) => (n === null ? `${more.charAt(0).toUpperCase()}${more.slice(1)} sin tope` : `Hasta ${n.toLocaleString("es-CL")} ${n === 1 ? one : more}`);
const sells = (key: PlanKey) => {
  const p = PLANS[key];
  return [many(p.limits.professionalsMax, "profesional", "profesionales"), `${p.whatsappIncluded.toLocaleString("es-CL")} WhatsApp al mes`, many(p.limits.sites, "sede", "sedes")];
};

/** Cobros y plan › Mi plan de Zensya: qué tienes, cuánto pagas y cuánto te queda. */
export default function PlanSettings({ plan }: { plan: PlanInfo }) {
  const toast = useToast();
  const confirm = useConfirm();
  const params = useSearchParams();
  const bill = useSetting("/api/billing/overview", (j) => j as unknown as Overview);
  const wa = useSetting("/api/messaging/whatsapp-usage", (j) => j as unknown as WhatsApp, { reply: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const data = bill.value;
  const [label, tone] = STATUS[plan.status];
  const debt = data?.charges.filter((c) => c.status === "OVERDUE") ?? [];
  const cardResult = params.get("tarjeta");

  async function post(key: string, url: string, body?: unknown) {
    setBusy(key);
    const res = await request<{ url?: string; message?: string }>(url, "POST", body);
    setBusy(null);
    if (res.ok) return res.data;
    toast({ message: res.error, tone: "error" });
    return null;
  }
  async function card() {
    const res = await post("card", "/api/billing/card");
    if (res?.url) window.location.href = res.url;
  }
  async function pay(c: Charge) {
    const res = await post(c.id, `/api/billing/charges/${c.id}/pay`);
    if (!res) return;
    toast({ message: res.message ?? "Pagado.", tone: "success" });
    await bill.load();
  }
  async function change(key: PlanKey) {
    if (!data) return;
    const from = PLANS[data.planKey];
    const to = PLANS[key];
    const keep = key === data.planKey;
    const message = keep
      ? `Sigues en ${to.name} y no cambia nada.`
      : to.priceClp > from.priceClp
        ? `Empieza hoy. Pagas solo la diferencia por los días que quedan hasta el ${day(data.nextDue)}; después, ${formatCLP(to.priceClp)} + IVA al mes.`
        : `Sigues en ${from.name} hasta el ${day(data.nextDue)}. Después pagas ${formatCLP(to.priceClp)} + IVA al mes. No se borra nada: si tienes más de lo que permite ${to.name}, solo no podrás agregar más.`;
    if (!(await confirm({ title: keep ? `¿Seguir en ${to.name}?` : `¿Cambiar a ${to.name}?`, message, confirmLabel: keep ? `Seguir en ${to.name}` : `Cambiar a ${to.name}` }))) return;
    const res = await post(`plan-${key}`, "/api/billing/plan", { planKey: key });
    if (!res) return;
    toast({ message: res.message ?? "Listo.", tone: "success" });
    await bill.load();
  }
  const lines = (list: Line[], iva: number, total: number) => (
    <ul className="flex flex-col gap-1.5 text-[14.5px] text-ink">
      {[...list.map((l) => [l.label, l.netClp] as const), ["IVA", iva] as const].map(([text, amount], i) => <li key={i} className="flex justify-between gap-4"><span className="text-ink-2">{text}</span><span className="tabular-nums">{formatCLP(amount)}</span></li>)}
      <li className="flex justify-between gap-4 font-semibold"><span>Total</span><span className="tabular-nums">{formatCLP(total)}</span></li>
    </ul>
  );

  return (
    <SettingPage id="plan" state={wa.state}>
      {cardResult ? <Banner tone={cardResult === "ok" ? "success" : "danger"}>{params.get("msg") ?? (cardResult === "ok" ? "Tu tarjeta quedó guardada." : "No se pudo guardar la tarjeta.")}</Banner> : null}
      {data?.readOnly || debt.length ? (
        <Banner tone="danger" action={debt.length && data?.card ? <Button loading={busy === debt[0].id} onClick={() => void pay(debt[0])}>Pagar {formatCLP(debt[0].amount)}</Button> : null}>
          <b>{data?.readOnly ? "Tu cuenta está en pausa: puedes ver todo, pero no cambiar nada." : "Tienes un pago atrasado."}</b>{" "}
          {data?.card ? "Al pagar, todo vuelve a funcionar solo." : "Agrega una tarjeta más abajo, o escríbenos a hola@zensya.cl para pagar por transferencia."}
        </Banner>
      ) : null}

      <SettingCard title={<>Plan {plan.planName.replace(/^plan /i, "")} <Badge tone={tone} className="ml-1 align-middle">{label}</Badge></>} hint={plan.grandfathered ? "Conservas todas las funciones que tenías antes de los planes." : plan.trialEnd ? `Tu prueba termina el ${plan.trialEnd}.` : undefined} action={<p className="font-display text-[20px] font-bold text-ink">{plan.price}<span className="font-sans text-[14px] font-normal text-ink-2"> al mes</span></p>}>
        {!data ? (
          <SettingWait error={bill.error} onRetry={() => void bill.load()} />
        ) : (
          <>
            {data.pending?.planKey ? (
              <Banner tone="warning" action={<Button variant="secondary" loading={busy === `plan-${data.planKey}`} onClick={() => void change(data.planKey)}>Seguir en {PLANS[data.planKey].name}</Button>}>
                Desde el {day(data.nextDue)} pasas al plan {PLANS[data.pending.planKey].name}.
              </Banner>
            ) : null}
            <details className="zs-inset rounded-2xl px-4 py-3.5">
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-x-4 text-[15.5px] font-semibold text-ink">
                <span>Próximo cobro: {day(data.nextDue)}</span>
                <span className="tabular-nums">{formatCLP(data.nextFee.total)} <span className="text-[14px] font-medium text-accent-strong">Ver detalle</span></span>
              </summary>
              <div className="mt-3 border-t border-slate-200/80 pt-3">
                {lines(data.nextFee.lines, data.nextFee.iva, data.nextFee.total)}
              </div>
            </details>
            {data.nextIsEntry ? <p className="-mt-2 text-[14.5px] leading-relaxed text-ink-2">Es tu primer mes, a precio de entrada. Después, el plan vale {formatCLP(PLANS[data.pending?.planKey ?? data.planKey].priceClp)} más IVA al mes.</p> : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex min-w-0 flex-1 basis-[260px] items-start gap-2.5 text-[15px] text-ink">
                <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
                <span>{data.card ? <>Se cobra solo a tu {data.card.brand ?? "tarjeta"} terminada en <b>{data.card.last4}</b>.</> : "Sin tarjeta: pagas por transferencia. Con una tarjeta se cobra solo y te olvidas."}{data.cardMode === "simulado" ? " Modo de prueba: no se cobra de verdad." : ""}</span>
              </p>
              <Button variant="secondary" loading={busy === "card"} onClick={() => void card()}>{data.card ? "Cambiar tarjeta" : "Agregar tarjeta"}</Button>
            </div>
          </>
        )}
      </SettingCard>

      <SettingCard title="¿Cuánto te queda?" hint="Si llegas al tope no se borra nada: solo no puedes agregar más.">
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {wa.value ? <Bar label="WhatsApp de este mes" used={wa.value.sent} limit={wa.value.included} /> : null}
          {plan.meters.map((m) => <Bar key={m.label} {...m} />)}
        </div>
        {plan.ai.length ? <p className="text-[14.5px] text-ink-2">También tienes contratado: {plan.ai.join(", ")}.</p> : null}
        {wa.value ? (
          <div className="border-t border-slate-200/80 pt-5">
            <ToggleRow
              title="Seguir enviando WhatsApp si se acaban"
              hint={`Cada mensaje extra cuesta ${formatCLP(WHATSAPP_EXTRA_MESSAGE_CLP)} + IVA y se suma a tu próximo cobro. Apagado, los avisos salen por correo.${wa.value.overage ? ` Este mes llevas ${wa.value.overage.toLocaleString("es-CL")} extra: ${formatCLP(wa.value.overageChargeClp)} + IVA.` : ""}`}
              checked={wa.value.overageEnabled}
              disabled={!wa.value.canEdit}
              onChange={(overageEnabled) => void wa.save({ overageEnabled })}
            />
          </div>
        ) : null}
      </SettingCard>

      {data ? (
        <SettingCard title="Cambiar de plan">
          <ul className="grid gap-3 sm:grid-cols-2">
            {PLAN_KEYS.map((k) => {
              const mine = k === data.planKey;
              return (
                <li key={k} className={cn("flex flex-col gap-2 rounded-2xl border p-4", mine ? "border-accent bg-accent-soft/60" : "border-slate-200 bg-white")}>
                  <p className="flex items-baseline justify-between gap-2"><b className="font-display text-[17px] text-ink">{PLANS[k].name}</b><span className="text-[14.5px] text-ink-2"><b className="tabular-nums text-ink">{formatCLP(PLANS[k].priceClp)}</b> + IVA</span></p>
                  <ul className="flex flex-col gap-0.5 text-[14.5px] text-ink-2">{sells(k).map((t) => <li key={t}>{t}</li>)}</ul>
                  <div className="mt-auto pt-2">{mine ? <p className="flex h-11 items-center text-[14.5px] font-semibold text-accent-strong">Es el que tienes</p> : <Button variant="secondary" className="w-full" loading={busy === `plan-${k}`} disabled={busy !== null} onClick={() => void change(k)}>Cambiar a {PLANS[k].name}</Button>}</div>
                </li>
              );
            })}
          </ul>
          <Compare mine={plan.current} />
        </SettingCard>
      ) : null}

      {data?.charges.length ? (
        <SettingCard title="Lo que has pagado" action={data.charges.length > 3 && !all ? <Button variant="ghost" onClick={() => setAll(true)}>Ver los {data.charges.length}</Button> : null}>
          <ul className="flex flex-col gap-2">
            {(all ? data.charges : data.charges.slice(0, 3)).map((c) => {
              const [text, color] = CHARGE[c.status];
              return (
                <li key={c.id} className="rounded-2xl border border-slate-200 bg-white/70 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink">{month(c.period)}{c.kind === "PRORATION" ? " · cambio de plan" : ""}</p>
                      {c.status === "PAID" || c.status === "VOID" ? null : <p className="text-[14px] text-ink-2">Vence el {day(c.dueDay)}{c.lastError ? ` · ${c.lastError}` : ""}</p>}
                    </div>
                    <span className="flex items-center gap-3">
                      <b className="tabular-nums text-ink">{formatCLP(c.amount)}</b>
                      <Badge tone={color}>{text}</Badge>
                      {(c.status === "PENDING" || c.status === "OVERDUE") && data.card ? <Button size="sm" loading={busy === c.id} onClick={() => void pay(c)}>Pagar</Button> : null}
                      {c.payments.map((p) => <a key={p.id} className="text-[14px] font-semibold text-accent-strong hover:underline" href={`/configuracion/plan/comprobante/${p.id}`}>Comprobante</a>)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </SettingCard>
      ) : null}
      <p className="text-[14.5px] text-ink-2">¿Dudas con un cobro? <a className={cn(linkButton(), "ml-2")} href="mailto:hola@zensya.cl">Escríbenos</a></p>
    </SettingPage>
  );
}

function Bar({ label, used, limit, text, note }: Meter) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const full = limit !== null && used >= limit;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[15px]">
        <span className="text-ink-2">{label}</span>
        <span className="font-semibold tabular-nums text-ink">{text ?? (limit === null ? `${used.toLocaleString("es-CL")} · sin tope` : `${used.toLocaleString("es-CL")} de ${limit.toLocaleString("es-CL")}`)}</span>
      </div>
      {limit === null ? null : (
        <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/70">
          <div className={cn("h-full rounded-full", full ? "bg-danger" : pct >= 80 ? "bg-amber-500" : "bg-accent")} style={{ width: `${used ? Math.max(2, pct) : 0}%` }} />
        </div>
      )}
      {full || note ? <p className={cn("mt-1.5 text-[13.5px]", full ? "font-semibold text-danger" : "text-ink-2")}>{full ? "Llegaste al tope" : note}</p> : null}
    </div>
  );
}

/** Qué trae cada plan. Solo lo que ya existe: lo que falta construir no se promete. */
function Compare({ mine }: { mine: PlanKey }) {
  const rows = FEATURES.filter((f) => !f.soon);
  const modules = Array.from(new Set(rows.map((f) => f.module)));
  return (
    <details>
      <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Comparar todo lo que trae cada plan</summary>
      <div className="mt-3 flex flex-col gap-2">
        {modules.map((m) => (
          <details key={m} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <summary className="cursor-pointer text-[15px] font-semibold text-ink">{m}</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-[14px]">
                <thead><tr className="text-ink-2"><th className="py-1.5 pr-3 font-medium">&nbsp;</th>{PLAN_KEYS.map((p) => <th key={p} className={cn("py-1.5 pr-3 font-semibold", p === mine && "text-accent-strong")}>{PLANS[p].name}</th>)}</tr></thead>
                <tbody>
                  {rows.filter((f) => f.module === m).map((f) => (
                    <tr key={f.key} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-3 text-ink">{f.label}</td>
                      {PLAN_KEYS.map((p) => <td key={p} className="py-2 pr-3 text-ink-2">{f[p] === true ? "Sí" : f[p] === false ? "—" : f[p]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </div>
    </details>
  );
}
