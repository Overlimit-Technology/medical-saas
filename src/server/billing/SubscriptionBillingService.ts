import { Prisma, type SubscriptionPaymentMethod } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { PLANS, WHATSAPP_EXTRA_MESSAGE_CLP, normalizePlanKey, type PlanKey } from "@/lib/plans/catalog";
import { includedMessages, overageCount, previousPeriod, quotaPeriod } from "@/lib/messaging/whatsappQuota";
import {
  billingDayOf,
  billingWindow,
  canMoveTo,
  composeFee,
  dueDayOf,
  dunningStep,
  effectivePlanKey,
  nextPeriod,
  planChange,
  READ_ONLY_AFTER_DAYS,
  daysBetween,
  type Fee,
  type FeeLine,
} from "@/lib/billing/subscription";
import { planUsage, invalidateEntitlements } from "@/server/plans/EntitlementsService";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";
import { recordSuperAdminAction, recordSuperAdminActionNow, SYSTEM_ACTOR, type AuditActor } from "@/server/super-admin/audit";
import { flowClient, FlowError } from "./flow";
import { issueInvoice } from "./invoicing";

/**
 * 3.5 · Cobro de la suscripción a las clínicas (Zensya cobra a la clínica).
 * - Un cobro por período («2026-12») el día de cobro de la clínica, con la cuota desglosada.
 * - Con tarjeta registrada en Flow se cobra solo; si falla, se reintenta en cada recordatorio.
 * - Morosidad: recordatorio el día del cobro, a los 3 y a los 6 días; a los 7, solo lectura. Al pagar se reactiva sola.
 * - El pago manual (transferencia) lo registra el super-admin.
 */

export class BillingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "BillingError";
  }
}

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const dueAt = (day: string) => chileLocalToDate(day, "12:00");
const OPEN = ["PENDING", "OVERDUE"] as const;
const CHANNEL_LABEL: Record<string, string> = { INSTAGRAM: "Instagram", MESSENGER: "Messenger", WHATSAPP: "WhatsApp" };

async function settings() {
  const row = await prisma.billingSettings.findUnique({ where: { id: "default" } }).catch(() => null);
  return { entryPriceClp: row ? row.entryPriceClp : 990 };
}

// ---------------------------------------------------------------------------
// Composición de la cuota
// ---------------------------------------------------------------------------

/** Cuota de una clínica para un período, desglosada (plan + extras + WhatsApp del mes anterior). */
export async function feeFor(clinicId: string, period: string, opts: { forceRegular?: boolean } = {}): Promise<{ planKey: PlanKey; fee: Fee; entry: boolean }> {
  const [sub, usage, channels, prevUsage, previousCharges, cfg] = await Promise.all([
    prisma.clinicSubscription.findUnique({ where: { clinicId }, select: { planKey: true, pendingPlanKey: true, pendingFrom: true } }),
    planUsage(clinicId),
    prisma.metaConnection.findMany({ where: { clinicId, status: "CONNECTED", monthlyFeeClp: { gt: 0 } }, select: { channel: true, monthlyFeeClp: true } }),
    prisma.whatsAppUsage.findUnique({ where: { clinicId_period: { clinicId, period: previousPeriod(period) } }, select: { sent: true, included: true } }),
    prisma.subscriptionCharge.count({ where: { clinicId, status: { not: "VOID" }, kind: { in: ["MONTHLY", "ENTRY"] } } }),
    settings(),
  ]);
  const planKey = effectivePlanKey(sub, period);
  const plan = PLANS[planKey];
  // Canales con costo: uno por canal (aunque tenga varias páginas) y solo en planes que no los incluyen.
  const byChannel = new Map<string, number>();
  if (plan.paidChannelClp !== null) for (const c of channels) byChannel.set(c.channel, Math.max(byChannel.get(c.channel) ?? 0, c.monthlyFeeClp));
  const paidChannels = Array.from(byChannel.entries()).map(([ch, fee]) => ({ label: `${CHANNEL_LABEL[ch] ?? ch} (canal adicional)`, feeClp: fee }));
  const extra = prevUsage ? overageCount(prevUsage.sent, prevUsage.included || includedMessages(planKey)) : 0;
  const entry = !opts.forceRegular && previousCharges === 0 && cfg.entryPriceClp !== null;
  const fee = composeFee({
    planKey,
    professionals: usage.professionals,
    paidChannels,
    whatsappOverage: extra > 0 ? { count: extra, unitClp: WHATSAPP_EXTRA_MESSAGE_CLP, period: previousPeriod(period) } : null,
    entryPriceClp: entry ? cfg.entryPriceClp : null,
  });
  return { planKey, fee, entry };
}

// ---------------------------------------------------------------------------
// Generar cobros (cron diario)
// ---------------------------------------------------------------------------

/** Aplica una baja de plan pendiente cuando llega su período. */
async function applyPendingDowngrade(clinicId: string, period: string) {
  const sub = await prisma.clinicSubscription.findUnique({ where: { clinicId }, select: { planKey: true, pendingPlanKey: true, pendingFrom: true } });
  const to = normalizePlanKey(sub?.pendingPlanKey);
  if (!sub || !to || !sub.pendingFrom || sub.pendingFrom > period) return;
  await prisma.$transaction([
    prisma.clinicSubscription.update({ where: { clinicId }, data: { planKey: to, pendingPlanKey: null, pendingFrom: null } }),
    prisma.clinic.update({ where: { id: clinicId }, data: { planName: PLANS[to].name, monthlyPrice: PLANS[to].priceClp } }),
  ]);
  invalidateEntitlements(clinicId);
  await recordSuperAdminActionNow({ actor: SYSTEM_ACTOR, clinicId, action: "CLINIC_CHANGE_PLAN", summary: `Baja de plan aplicada: ${PLANS[to].name} desde ${period}.`, before: { planKey: sub.planKey }, after: { planKey: to } });
}

async function createCharge(input: { clinicId: string; period: string; kind: "MONTHLY" | "ENTRY" | "PRORATION"; planKey: PlanKey; fee: Fee; dueDay: string }) {
  return prisma.subscriptionCharge.create({
    data: {
      clinicId: input.clinicId,
      period: input.period,
      kind: input.kind,
      planName: PLANS[input.planKey].name,
      amount: new Prisma.Decimal(input.fee.total),
      netClp: input.fee.net,
      ivaClp: input.fee.iva,
      lines: input.fee.lines as unknown as Prisma.InputJsonValue,
      dueDate: dueAt(input.dueDay),
    },
  });
}

/**
 * Cobro del período actual de cada clínica activa cuyo día de cobro ya llegó. Idempotente por (clínica, período).
 * Solo entran las clínicas con día de cobro definido por el super-admin (Cobranza): así, al desplegar, las clínicas
 * que ya existían no reciben cobros ni pasan a morosidad hasta que alguien active su cobranza a propósito.
 */
export async function generateCharges(now = new Date(), actor: AuditActor = SYSTEM_ACTOR) {
  const today = chileDateString(now);
  const period = today.slice(0, 7);
  const clinics = await prisma.clinic.findMany({
    where: { isActive: true, billingStatus: { in: ["ACTIVE", "PAST_DUE"] }, canceledAt: null, billingDay: { not: null } },
    select: { id: true, billingDay: true, subscriptionStartedAt: true, createdAt: true, flowCustomerId: true, billingMethod: true },
  });
  let created = 0;
  let charged = 0;
  for (const c of clinics) {
    const dueDay = dueDayOf(period, billingDayOf(c.billingDay, c.subscriptionStartedAt ?? c.createdAt));
    if (today < dueDay) continue;
    const exists = await prisma.subscriptionCharge.findUnique({ where: { clinicId_period: { clinicId: c.id, period } }, select: { id: true } });
    if (exists) continue;
    await applyPendingDowngrade(c.id, period);
    const { planKey, fee, entry } = await feeFor(c.id, period);
    try {
      const charge = await createCharge({ clinicId: c.id, period, kind: entry ? "ENTRY" : "MONTHLY", planKey, fee, dueDay });
      created++;
      if (c.flowCustomerId && c.billingMethod !== "TRANSFER") {
        const r = await attemptCard(charge.id, now);
        if (r.status === "PAID") charged++;
      }
    } catch (e) {
      // Otro proceso lo creó al mismo tiempo (único por clínica y período): seguir.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  if (created) await recordSuperAdminActionNow({ actor, clinicId: null, action: "CHARGES_GENERATE", summary: `${created} cobros del período ${period} (${charged} pagados con tarjeta).` });
  return { period, created, charged };
}

// ---------------------------------------------------------------------------
// Cargo a tarjeta (Flow)
// ---------------------------------------------------------------------------

export async function attemptCard(chargeId: string, now = new Date()): Promise<{ status: "PAID" | "REJECTED" | "PENDING" | "NO_CARD" | "SKIPPED"; message?: string }> {
  const charge = await prisma.subscriptionCharge.findUnique({ where: { id: chargeId }, include: { clinic: { select: { id: true, flowCustomerId: true } } } });
  if (!charge || charge.status === "PAID" || charge.status === "VOID") return { status: "SKIPPED" };
  if (!charge.clinic.flowCustomerId) return { status: "NO_CARD" };
  const attempt = charge.attemptCount + 1;
  try {
    const r = await flowClient().charge({
      customerId: charge.clinic.flowCustomerId,
      amount: Number(charge.amount),
      subject: `Zensya · ${charge.planName ?? "Suscripción"} · ${charge.period}`,
      commerceOrder: `zs-${charge.id}-${attempt}`,
      currency: "CLP",
    });
    await prisma.subscriptionCharge.update({ where: { id: charge.id }, data: { attemptCount: attempt, lastAttemptAt: now, flowOrder: r.flowOrder, lastError: r.status === "PAID" ? null : (r.message ?? "La tarjeta fue rechazada.") } });
    await recordSuperAdminActionNow({ actor: SYSTEM_ACTOR, clinicId: charge.clinicId, action: "CHARGE_CARD_ATTEMPT", summary: `Cargo a tarjeta ${charge.period}: ${r.status === "PAID" ? "aprobado" : r.status === "PENDING" ? "pendiente" : "rechazado"} (${clp(Number(charge.amount))}).` });
    if (r.status === "PAID") {
      await recordPayment({ clinicId: charge.clinicId, chargeId: charge.id, amount: Number(charge.amount), paidAt: now, method: "CARD", source: "FLOW", reference: r.flowOrder, actor: SYSTEM_ACTOR });
    }
    return { status: r.status, message: r.message ?? undefined };
  } catch (e) {
    const message = e instanceof FlowError ? e.message : "No se pudo conectar con Flow.";
    await prisma.subscriptionCharge.update({ where: { id: charge.id }, data: { attemptCount: attempt, lastAttemptAt: now, lastError: message } });
    return { status: "REJECTED", message };
  }
}

// ---------------------------------------------------------------------------
// Pagos
// ---------------------------------------------------------------------------

export type RecordPaymentInput = {
  clinicId: string;
  chargeId?: string | null;
  amount: number;
  paidAt: Date;
  method: SubscriptionPaymentMethod;
  source?: "MANUAL" | "FLOW";
  reference?: string | null;
  note?: string | null;
  actor: AuditActor;
};

export async function recordPayment(input: RecordPaymentInput) {
  if (!(input.amount > 0)) throw new BillingError("El monto debe ser mayor a cero.");
  const payment = await prisma.$transaction(async (tx) => {
    if (input.chargeId) {
      const charge = await tx.subscriptionCharge.findUnique({ where: { id: input.chargeId }, select: { clinicId: true, status: true } });
      if (!charge || charge.clinicId !== input.clinicId) throw new BillingError("El cobro no existe.", 404);
      if (charge.status === "VOID") throw new BillingError("Ese cobro está anulado.", 409);
    }
    const p = await tx.subscriptionPayment.create({
      data: {
        clinicId: input.clinicId,
        chargeId: input.chargeId ?? null,
        amount: new Prisma.Decimal(Math.round(input.amount)),
        paidAt: input.paidAt,
        method: input.method,
        source: input.source ?? "MANUAL",
        reference: input.reference?.trim() || null,
        note: input.note?.trim() || null,
        recordedByUserId: input.actor.userId,
        recordedByEmail: input.actor.email,
      },
    });
    if (input.chargeId) {
      const [charge, paid] = await Promise.all([
        tx.subscriptionCharge.findUniqueOrThrow({ where: { id: input.chargeId }, select: { amount: true } }),
        tx.subscriptionPayment.aggregate({ where: { chargeId: input.chargeId }, _sum: { amount: true } }),
      ]);
      if (Number(paid._sum.amount ?? 0) >= Number(charge.amount)) {
        await tx.subscriptionCharge.update({ where: { id: input.chargeId }, data: { status: "PAID", paidAt: input.paidAt, lastError: null } });
      }
    }
    await recordSuperAdminAction(tx, {
      actor: input.actor,
      clinicId: input.clinicId,
      action: "PAYMENT_RECORD",
      summary: `Pago de ${clp(input.amount)} (${input.method === "CARD" ? "tarjeta" : input.method === "TRANSFER" ? "transferencia" : input.method.toLowerCase()}).`,
      after: { chargeId: input.chargeId ?? null, reference: input.reference ?? null },
    });
    return p;
  });
  await unlockIfClear(input.clinicId, input.actor);
  // Comprobante a la administración de la clínica (campana y correo) y punto de integración de la factura.
  await notifyClinicAdmins({
    clinicId: input.clinicId,
    title: "Recibimos el pago de tu suscripción",
    message: `Registramos un pago de ${clp(input.amount)} el ${chileDateString(input.paidAt).split("-").reverse().join("-")}. Puedes ver el comprobante en Configuración › Plan.`,
    dedupeKey: `sub-pay-${payment.id}`,
    referenceType: "SUBSCRIPTION_PAYMENT",
    referenceId: payment.id,
    href: `/configuracion/plan/comprobante/${payment.id}`,
  });
  await prisma.subscriptionPayment.update({ where: { id: payment.id }, data: { receiptEmailStatus: "ENVIADO" } }).catch(() => undefined);
  if (input.chargeId) {
    const ref = await issueInvoice({ chargeId: input.chargeId, paymentId: payment.id, source: input.source ?? "MANUAL" }).catch(() => null);
    if (ref) await prisma.subscriptionCharge.update({ where: { id: input.chargeId }, data: { invoiceRef: ref } }).catch(() => undefined);
  }
  return payment;
}

/** Sin cobros vencidos por 7 días o más: se quita el solo lectura. Sin cobros vencidos: vuelve a «Activo». */
export async function unlockIfClear(clinicId: string, actor: AuditActor = SYSTEM_ACTOR, now = new Date()) {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { billingReadOnlyAt: true, billingStatus: true } });
  if (!clinic) return;
  const open = await prisma.subscriptionCharge.findMany({ where: { clinicId, status: { in: [...OPEN] } }, select: { dueDate: true } });
  const today = chileDateString(now);
  const locking = open.some((c) => daysBetween(chileDateString(c.dueDate), today) >= READ_ONLY_AFTER_DAYS);
  const overdue = open.some((c) => daysBetween(chileDateString(c.dueDate), today) >= 1);
  const data: Prisma.ClinicUpdateInput = {};
  if (clinic.billingReadOnlyAt && !locking) data.billingReadOnlyAt = null;
  if (clinic.billingStatus === "PAST_DUE" && !overdue) data.billingStatus = "ACTIVE";
  if (!Object.keys(data).length) return;
  await prisma.clinic.update({ where: { id: clinicId }, data });
  if (data.billingReadOnlyAt === null) await recordSuperAdminActionNow({ actor, clinicId, action: "CLINIC_UNLOCK", summary: "Pago al día: la cuenta vuelve a funcionar normalmente." });
}

// ---------------------------------------------------------------------------
// Morosidad (cron diario)
// ---------------------------------------------------------------------------

const REMINDER_COPY = [
  (amount: string) => ({ title: "Hoy vence la cuota de Zensya", message: `Hoy vence tu cuota de ${amount}. Puedes pagar con tarjeta o transferencia desde Configuración › Plan.` }),
  (amount: string) => ({ title: "Tu cuota de Zensya está atrasada", message: `Tu cuota de ${amount} lleva 3 días atrasada. Págala desde Configuración › Plan para evitar que la cuenta pase a solo lectura.` }),
  (amount: string) => ({ title: "Mañana tu cuenta pasa a solo lectura", message: `Tu cuota de ${amount} lleva 6 días atrasada. Si no se paga, desde mañana se podrá ver todo pero no crear citas, cobros ni fichas.` }),
];

export async function runDunning(now = new Date()) {
  const today = chileDateString(now);
  const charges = await prisma.subscriptionCharge.findMany({
    where: { status: { in: [...OPEN] }, dueDate: { lte: now } },
    include: { clinic: { select: { id: true, billingReadOnlyAt: true, billingStatus: true, flowCustomerId: true, billingMethod: true } } },
    orderBy: { dueDate: "asc" },
  });
  const out = { reminded: 0, overdue: 0, locked: 0, charged: 0 };
  for (const c of charges) {
    const step = dunningStep({ status: c.status, dueDay: chileDateString(c.dueDate), reminderCount: c.reminderCount }, today);
    if (step.daysOverdue >= 1 && c.status === "PENDING") {
      await prisma.subscriptionCharge.update({ where: { id: c.id }, data: { status: "OVERDUE" } });
      if (c.clinic.billingStatus === "ACTIVE") await prisma.clinic.update({ where: { id: c.clinicId }, data: { billingStatus: "PAST_DUE" } });
      await recordSuperAdminActionNow({ actor: SYSTEM_ACTOR, clinicId: c.clinicId, action: "CHARGE_OVERDUE", summary: `Cobro ${c.period} vencido.` });
      out.overdue++;
    }
    if (step.remind !== null) {
      // Con tarjeta: reintentar antes de recordar (el día del cobro ya se intentó al generarlo).
      if (step.remind > 0 && c.clinic.flowCustomerId && c.clinic.billingMethod !== "TRANSFER") {
        const r = await attemptCard(c.id, now);
        if (r.status === "PAID") {
          out.charged++;
          continue;
        }
      }
      const copy = REMINDER_COPY[step.remind](clp(Number(c.amount)));
      await notifyClinicAdmins({ clinicId: c.clinicId, ...copy, dedupeKey: `sub-remind-${c.id}-${step.remind}`, referenceType: "SUBSCRIPTION_CHARGE", referenceId: c.id, href: "/configuracion/plan" });
      await prisma.subscriptionCharge.update({ where: { id: c.id }, data: { reminderCount: step.remind + 1, lastReminderAt: now } });
      await recordSuperAdminActionNow({ actor: SYSTEM_ACTOR, clinicId: c.clinicId, action: "CHARGE_REMIND", summary: `Recordatorio ${step.remind + 1} de 3 del cobro ${c.period}.` });
      out.reminded++;
    }
    if (step.lock && !c.clinic.billingReadOnlyAt) {
      await prisma.clinic.update({ where: { id: c.clinicId }, data: { billingReadOnlyAt: now, billingStatus: "PAST_DUE" } });
      c.clinic.billingReadOnlyAt = now;
      await notifyClinicAdmins({ clinicId: c.clinicId, title: "Tu cuenta quedó en solo lectura", message: `La cuota de ${clp(Number(c.amount))} lleva ${step.daysOverdue} días atrasada. Puedes ver todo, incluidas las fichas, pero no crear citas, cobros ni fichas hasta pagar. Al pagar se reactiva sola.`, dedupeKey: `sub-lock-${c.id}`, href: "/configuracion/plan" });
      await recordSuperAdminActionNow({ actor: SYSTEM_ACTOR, clinicId: c.clinicId, action: "CLINIC_READ_ONLY", summary: `Cuenta en solo lectura por el cobro ${c.period} (${step.daysOverdue} días de atraso).` });
      out.locked++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cambio de plan (lo pide la clínica, solo ADMIN)
// ---------------------------------------------------------------------------

export async function changePlan(input: { clinicId: string; to: string; actor: AuditActor; now?: Date }) {
  const now = input.now ?? new Date();
  const to = normalizePlanKey(input.to);
  if (!to) throw new BillingError("Ese plan no existe.");
  const [clinic, sub, usage] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { billingDay: true, subscriptionStartedAt: true, createdAt: true, billingStatus: true } }),
    prisma.clinicSubscription.findUnique({ where: { clinicId: input.clinicId } }),
    planUsage(input.clinicId),
  ]);
  if (!clinic) throw new BillingError("Sede no encontrada.", 404);
  const from = normalizePlanKey(sub?.planKey) ?? "total";
  const allowed = canMoveTo(to, usage.professionals);
  if (!allowed.ok) throw new BillingError(allowed.reason, 409);
  const today = chileDateString(now);
  const window = billingWindow(today, billingDayOf(clinic.billingDay, clinic.subscriptionStartedAt ?? clinic.createdAt));
  const change = planChange({ from, to, today, periodStart: window.start, periodEnd: window.end });

  if (change.kind === "SAME") {
    if (sub?.pendingPlanKey) {
      await prisma.clinicSubscription.update({ where: { clinicId: input.clinicId }, data: { pendingPlanKey: null, pendingFrom: null } });
      await recordSuperAdminActionNow({ actor: input.actor, clinicId: input.clinicId, action: "CLINIC_CHANGE_PLAN", summary: `Se anuló la baja de plan pendiente; sigue en ${PLANS[from].name}.` });
      return { kind: "CANCELLED_DOWNGRADE" as const, message: `Listo: sigues en ${PLANS[from].name}.` };
    }
    throw new BillingError(`Ya estás en el plan ${PLANS[from].name}.`, 409);
  }

  if (change.kind === "DOWNGRADE") {
    const pendingFrom = window.end.slice(0, 7);
    await prisma.clinicSubscription.upsert({
      where: { clinicId: input.clinicId },
      create: { clinicId: input.clinicId, planKey: from, pendingPlanKey: to, pendingFrom },
      update: { pendingPlanKey: to, pendingFrom },
    });
    await recordSuperAdminActionNow({ actor: input.actor, clinicId: input.clinicId, action: "CLINIC_CHANGE_PLAN", summary: `Baja programada de ${PLANS[from].name} a ${PLANS[to].name} desde ${pendingFrom}.`, before: { planKey: from }, after: { pendingPlanKey: to, pendingFrom } });
    const d = window.end.split("-").reverse().join("-");
    return { kind: "DOWNGRADE" as const, message: `Pasarás a ${PLANS[to].name} desde el próximo cobro (${d}). Hasta entonces sigues con ${PLANS[from].name}.` };
  }

  // Subir: de inmediato, con la diferencia proporcional a los días que faltan.
  await prisma.$transaction([
    prisma.clinicSubscription.upsert({ where: { clinicId: input.clinicId }, create: { clinicId: input.clinicId, planKey: to }, update: { planKey: to, pendingPlanKey: null, pendingFrom: null } }),
    prisma.clinic.update({ where: { id: input.clinicId }, data: { planName: PLANS[to].name, monthlyPrice: PLANS[to].priceClp } }),
  ]);
  invalidateEntitlements(input.clinicId);
  let chargeId: string | null = null;
  let paid = false;
  if (change.prorationNet > 0 && clinic.billingStatus !== "TRIAL") {
    const n = await prisma.subscriptionCharge.count({ where: { clinicId: input.clinicId, kind: "PRORATION", period: { startsWith: `${today.slice(0, 7)}-A` } } });
    const lines: FeeLine[] = [{ kind: "PRORATION", label: `Cambio de ${PLANS[from].name} a ${PLANS[to].name}: ${change.daysLeft} de ${change.daysTotal} días`, netClp: change.prorationNet }];
    const fee = composeFee({ planKey: to, professionals: 0, paidChannels: [], whatsappOverage: null, entryPriceClp: null });
    const net = change.prorationNet;
    const total = net + Math.round(net * 0.19);
    const charge = await createCharge({ clinicId: input.clinicId, period: `${today.slice(0, 7)}-A${n + 1}`, kind: "PRORATION", planKey: to, fee: { ...fee, lines, net, iva: total - net, total }, dueDay: today });
    chargeId = charge.id;
    paid = (await attemptCard(charge.id, now)).status === "PAID";
  }
  await recordSuperAdminActionNow({ actor: input.actor, clinicId: input.clinicId, action: "CLINIC_CHANGE_PLAN", summary: `Subió de ${PLANS[from].name} a ${PLANS[to].name}${change.prorationNet > 0 ? ` (diferencia ${clp(change.prorationNet)} + IVA)` : ""}.`, before: { planKey: from }, after: { planKey: to, chargeId } });
  return {
    kind: "UPGRADE" as const,
    chargeId,
    message:
      change.prorationNet > 0 && chargeId
        ? `Ya estás en ${PLANS[to].name}. La diferencia por los ${change.daysLeft} días que quedan es ${clp(change.prorationNet)} + IVA${paid ? " y se cobró a tu tarjeta." : "; la verás en tu historial de cobros."}`
        : `Ya estás en ${PLANS[to].name}.`,
  };
}

// ---------------------------------------------------------------------------
// Tarjeta (Flow)
// ---------------------------------------------------------------------------

export async function startCardRegister(input: { clinicId: string; returnUrl: string }) {
  const clinic = await prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { id: true, name: true, email: true, flowCustomerId: true } });
  if (!clinic) throw new BillingError("Sede no encontrada.", 404);
  const flow = flowClient();
  let customerId = clinic.flowCustomerId;
  if (!customerId) {
    const admin = await prisma.user.findFirst({ where: { status: "ACTIVE", role: "ADMIN", clinicMemberships: { some: { clinicId: clinic.id, status: "ACTIVE" } } }, select: { email: true }, orderBy: { createdAt: "asc" } });
    const email = clinic.email || admin?.email;
    if (!email) throw new BillingError("La sede necesita un correo para registrar la tarjeta.");
    customerId = (await flow.createCustomer({ name: clinic.name, email, externalId: clinic.id })).customerId;
    await prisma.clinic.update({ where: { id: clinic.id }, data: { flowCustomerId: customerId } });
  }
  return flow.startCardRegister({ customerId, returnUrl: input.returnUrl });
}

/** Vuelta de Flow tras registrar la tarjeta: guarda marca y últimos 4 y cobra lo pendiente. */
export async function finishCardRegister(input: { clinicId: string; token: string; actor: AuditActor; now?: Date }) {
  const clinic = await prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { flowCustomerId: true } });
  if (!clinic?.flowCustomerId) throw new BillingError("Primero inicia el registro de la tarjeta.", 409);
  const card = await flowClient().cardStatus(input.token);
  if (card.customerId && card.customerId !== clinic.flowCustomerId) throw new BillingError("La tarjeta no corresponde a esta sede.", 403);
  if (card.status !== "ACTIVE") return { ok: false as const, message: card.status === "PENDING" ? "Flow aún no confirma la tarjeta. Revisa en unos minutos." : "No se pudo registrar la tarjeta." };
  await prisma.clinic.update({ where: { id: input.clinicId }, data: { cardBrand: card.brand, cardLast4: card.last4, cardRegisteredAt: input.now ?? new Date(), billingMethod: "CARD" } });
  await recordSuperAdminActionNow({ actor: input.actor, clinicId: input.clinicId, action: "CLINIC_BILLING_UPDATE", summary: `Tarjeta registrada (${card.brand ?? "tarjeta"} terminada en ${card.last4 ?? "—"}).` });
  const open = await prisma.subscriptionCharge.findMany({ where: { clinicId: input.clinicId, status: { in: [...OPEN] } }, select: { id: true }, orderBy: { dueDate: "asc" } });
  let paid = 0;
  for (const c of open) if ((await attemptCard(c.id, input.now)).status === "PAID") paid++;
  return { ok: true as const, message: paid ? `Tarjeta guardada y se pagaron ${paid} cobro${paid === 1 ? "" : "s"} pendiente${paid === 1 ? "" : "s"}.` : "Tarjeta guardada. Los próximos cobros se harán solos." };
}

/** Pagar ahora con la tarjeta guardada (botón «Pagar» de la clínica). */
export async function payNow(clinicId: string, chargeId: string) {
  const charge = await prisma.subscriptionCharge.findUnique({ where: { id: chargeId }, select: { clinicId: true } });
  if (!charge || charge.clinicId !== clinicId) throw new BillingError("El cobro no existe.", 404);
  const r = await attemptCard(chargeId);
  if (r.status === "NO_CARD") throw new BillingError("Registra una tarjeta para pagar en línea o paga por transferencia.", 409);
  if (r.status === "PAID") return { ok: true as const, message: "Pago aprobado. ¡Gracias!" };
  if (r.status === "SKIPPED") return { ok: true as const, message: "Ese cobro ya estaba pagado." };
  throw new BillingError(r.message ?? "La tarjeta fue rechazada. Prueba con otra tarjeta o paga por transferencia.", 402);
}

// ---------------------------------------------------------------------------
// Vista de la clínica (/configuracion/plan)
// ---------------------------------------------------------------------------

export async function clinicBillingOverview(clinicId: string, now = new Date()) {
  const [clinic, sub, charges] = await Promise.all([
    prisma.clinic.findUnique({
      where: { id: clinicId },
      select: { billingStatus: true, billingDay: true, subscriptionStartedAt: true, createdAt: true, trialEndsAt: true, billingReadOnlyAt: true, cardBrand: true, cardLast4: true, billingMethod: true, settings: { select: { whatsappOverageEnabled: true } } },
    }),
    prisma.clinicSubscription.findUnique({ where: { clinicId }, select: { planKey: true, pendingPlanKey: true, pendingFrom: true } }),
    prisma.subscriptionCharge.findMany({ where: { clinicId }, orderBy: { dueDate: "desc" }, take: 24, include: { payments: { select: { id: true, amount: true, paidAt: true, method: true, reference: true } } } }),
  ]);
  if (!clinic) throw new BillingError("Sede no encontrada.", 404);
  const today = chileDateString(now);
  const billingDay = billingDayOf(clinic.billingDay, clinic.subscriptionStartedAt ?? clinic.createdAt);
  const window = billingWindow(today, billingDay);
  const nextPeriodKey = window.end.slice(0, 7);
  const next = await feeFor(clinicId, nextPeriodKey);
  const wa = await prisma.whatsAppUsage.findUnique({ where: { clinicId_period: { clinicId, period: quotaPeriod(now) } }, select: { sent: true, included: true } });
  const planKey = normalizePlanKey(sub?.planKey) ?? "total";
  return {
    planKey,
    pending: sub?.pendingPlanKey ? { planKey: normalizePlanKey(sub.pendingPlanKey), from: sub.pendingFrom } : null,
    status: clinic.billingStatus,
    readOnly: !!clinic.billingReadOnlyAt,
    billingDay,
    nextDue: window.end,
    nextFee: next.fee,
    nextIsEntry: next.entry,
    card: clinic.cardLast4 ? { brand: clinic.cardBrand, last4: clinic.cardLast4 } : null,
    method: clinic.billingMethod,
    whatsapp: { sent: wa?.sent ?? 0, included: wa?.included || includedMessages(planKey), overageEnabled: clinic.settings?.whatsappOverageEnabled ?? true },
    charges: charges.map((c) => ({
      id: c.id,
      period: c.period,
      kind: c.kind,
      planName: c.planName,
      amount: Number(c.amount),
      net: c.netClp,
      iva: c.ivaClp,
      lines: (Array.isArray(c.lines) ? c.lines : []) as FeeLine[],
      dueDay: chileDateString(c.dueDate),
      status: c.status,
      paidAt: c.paidAt?.toISOString() ?? null,
      lastError: c.lastError,
      payments: c.payments.map((p) => ({ id: p.id, amount: Number(p.amount), paidAt: p.paidAt.toISOString(), method: p.method })),
    })),
  };
}

/** Estado mínimo para el aviso de la barra superior (todas las pantallas). */
export async function billingBanner(clinicId: string, now = new Date()) {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { billingReadOnlyAt: true } });
  const open = await prisma.subscriptionCharge.findMany({ where: { clinicId, status: { in: [...OPEN] }, dueDate: { lte: now } }, select: { amount: true, dueDate: true }, orderBy: { dueDate: "asc" } });
  if (!open.length && !clinic?.billingReadOnlyAt) return null;
  const amount = open.reduce((a, c) => a + Number(c.amount), 0);
  const days = open.length ? daysBetween(chileDateString(open[0].dueDate), chileDateString(now)) : 0;
  return { readOnly: !!clinic?.billingReadOnlyAt, amount, daysOverdue: Math.max(0, days), lockInDays: Math.max(0, READ_ONLY_AFTER_DAYS - days) };
}

/** Comprobante de un pago (solo de la propia clínica). */
export async function paymentReceipt(clinicId: string, paymentId: string) {
  const p = await prisma.subscriptionPayment.findUnique({
    where: { id: paymentId },
    include: { charge: { select: { period: true, planName: true, netClp: true, ivaClp: true, lines: true, amount: true, invoiceRef: true } }, clinic: { select: { name: true, taxId: true } } },
  });
  if (!p || p.clinicId !== clinicId) return null;
  return p;
}

export { nextPeriod };
