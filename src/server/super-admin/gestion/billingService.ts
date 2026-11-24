import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { recordSuperAdminAction, SYSTEM_ACTOR, type AuditActor } from "./audit";
import {
  applyPayment,
  canRemind,
  canVoidCharge,
  daysOverdue,
  dueDateFor,
  effectiveBillingDay,
  formatPeriodLabel,
  generationPeriods,
  isPastDue,
  isValidPeriod,
  parsePaidAt,
  paymentPeriodRange,
  pastDueTransition,
  periodOf,
  periodStart,
  planChargeGeneration,
  shiftPeriod,
  weekStartOf,
  REMINDER_WINDOW_MS,
} from "./billingCalc";
import {
  formatChileDate,
  formatClp,
  PAYMENT_METHOD_LABELS,
  sendPlatformNotice,
} from "./billingEmails";
import type {
  BillingBoardDto,
  ChargeRowDto,
  ChargeStatus,
  EmailDeliveryStatus,
  PaymentMethod,
  PaymentRowDto,
} from "./dto";
import { GestionError } from "./errors";

// Cobros de suscripcion (la clinica le paga a Zensya). NO confundir con PaymentHistory (paciente -> clinica).

type Db = Prisma.TransactionClient;
const DAY_MS = 86_400_000;
const num = (value: Prisma.Decimal | number | null | undefined) => (value === null || value === undefined ? 0 : Number(value));

// ---------------------------------------------------------------------------------------------
// Generacion idempotente y paso a vencido
// ---------------------------------------------------------------------------------------------

export type SyncResult = { created: number; overdueMarked: number; pastDueClinics: number };

/**
 * Genera los cobros del periodo actual y el siguiente (o del periodo pedido), marca vencidos los pendientes cuyo
 * dia ya paso y pasa a PAST_DUE las sedes ACTIVE con algun vencido. Idempotente. Nunca suspende.
 */
export async function syncCharges(now = new Date(), options: { actor?: AuditActor; period?: string } = {}): Promise<SyncResult> {
  const actor = options.actor ?? SYSTEM_ACTOR;
  const periods = options.period ? [options.period] : generationPeriods(now);

  const clinics = await prisma.clinic.findMany({
    where: { isActive: true, billingStatus: { in: ["ACTIVE", "PAST_DUE"] }, monthlyPrice: { gt: 0 } },
    select: {
      id: true,
      isActive: true,
      billingStatus: true,
      monthlyPrice: true,
      planName: true,
      billingDay: true,
      subscriptionStartedAt: true,
    },
  });
  const existing = await prisma.subscriptionCharge.findMany({
    where: { period: { in: periods }, clinicId: { in: clinics.map((c) => c.id) } },
    select: { clinicId: true, period: true },
  });
  const toCreate = planChargeGeneration(
    clinics.map((c) => ({ ...c, monthlyPrice: c.monthlyPrice === null ? null : Number(c.monthlyPrice) })),
    periods,
    new Set(existing.map((e) => `${e.clinicId}:${e.period}`))
  );

  let created = 0;
  if (toCreate.length) {
    const result = await prisma.subscriptionCharge.createMany({
      data: toCreate.map((c) => ({ ...c, amount: new Prisma.Decimal(c.amount), status: "PENDING" as const })),
      skipDuplicates: true,
    });
    created = result.count;
    if (created > 0) {
      await recordSuperAdminAction(prisma, {
        actor,
        clinicId: null,
        action: "CHARGES_GENERATE",
        summary: `Se generaron ${created} cobro(s) de ${periods.join(" y ")}.`,
        after: { periods, created },
      });
    }
  }

  // Pendientes con vencimiento anterior a hoy (Chile) -> vencidos.
  const todayStart = chileLocalToDate(chileDateString(now), "00:00");
  const overdue = await prisma.subscriptionCharge.findMany({
    where: { status: "PENDING", dueDate: { lt: todayStart } },
    select: { id: true, clinicId: true, period: true, dueDate: true, clinic: { select: { name: true } } },
  });
  let overdueMarked = 0;
  for (const charge of overdue) {
    if (!isPastDue(charge.dueDate, now)) continue;
    const res = await prisma.subscriptionCharge.updateMany({ where: { id: charge.id, status: "PENDING" }, data: { status: "OVERDUE" } });
    if (res.count === 0) continue;
    overdueMarked += 1;
    await recordSuperAdminAction(prisma, {
      actor: SYSTEM_ACTOR,
      clinicId: charge.clinicId,
      action: "CHARGE_OVERDUE",
      summary: `El cobro de ${formatPeriodLabel(charge.period)} de ${charge.clinic.name} quedó vencido.`,
      before: { status: "PENDING" },
      after: { status: "OVERDUE", chargeId: charge.id },
    });
  }

  // Sedes al dia con algun vencido -> PAST_DUE (auditado como "sistema").
  const toPastDue = await prisma.clinic.findMany({
    where: { billingStatus: "ACTIVE", subscriptionCharges: { some: { status: "OVERDUE" } } },
    select: { id: true, name: true },
  });
  let pastDueClinics = 0;
  for (const clinic of toPastDue) {
    const res = await prisma.clinic.updateMany({ where: { id: clinic.id, billingStatus: "ACTIVE" }, data: { billingStatus: "PAST_DUE" } });
    if (res.count === 0) continue;
    pastDueClinics += 1;
    await recordSuperAdminAction(prisma, {
      actor: SYSTEM_ACTOR,
      clinicId: clinic.id,
      action: "CLINIC_PAST_DUE",
      summary: `${clinic.name} pasó a pago vencido por un cobro sin pagar.`,
      before: { billingStatus: "ACTIVE" },
      after: { billingStatus: "PAST_DUE" },
    });
  }

  return { created, overdueMarked, pastDueClinics };
}

/** syncCharges que nunca rompe una pantalla: devuelve null y registra el error. */
export async function syncChargesSafe(now = new Date()): Promise<SyncResult | null> {
  try {
    return await syncCharges(now);
  } catch (error) {
    console.error("[gestion] no se pudieron sincronizar los cobros:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Periodo valido para generar a mano: el actual o hasta 12 meses adelante (no se genera historial hacia atras). */
export function assertGenerablePeriod(period: string, now: Date) {
  if (!isValidPeriod(period)) throw new GestionError("Periodo invalido (usa AAAA-MM).", 400);
  const current = periodOf(now);
  if (period < current) throw new GestionError("No se generan cobros de meses pasados.", 400);
  if (period > shiftPeriod(current, 12)) throw new GestionError("El periodo esta demasiado lejos.", 400);
}

/** Recalcula PAST_DUE <-> ACTIVE de una sede segun sus cobros vencidos. */
async function recomputePastDue(tx: Db, clinicId: string, actor: AuditActor): Promise<"PAST_DUE" | "ACTIVE" | null> {
  const clinic = await tx.clinic.findUnique({ where: { id: clinicId }, select: { name: true, billingStatus: true } });
  if (!clinic) return null;
  const overdue = await tx.subscriptionCharge.count({ where: { clinicId, status: "OVERDUE" } });
  const next = pastDueTransition(clinic.billingStatus, overdue > 0);
  if (!next) return null;
  await tx.clinic.update({ where: { id: clinicId }, data: { billingStatus: next } });
  await recordSuperAdminAction(tx, {
    actor,
    clinicId,
    action: next === "ACTIVE" ? "CLINIC_PAID" : "CLINIC_PAST_DUE",
    summary: next === "ACTIVE" ? `${clinic.name} quedó al día.` : `${clinic.name} pasó a pago vencido.`,
    before: { billingStatus: clinic.billingStatus },
    after: { billingStatus: next },
  });
  return next;
}

// ---------------------------------------------------------------------------------------------
// DTO
// ---------------------------------------------------------------------------------------------

type ChargeWithClinic = {
  id: string;
  clinicId: string;
  period: string;
  planName: string | null;
  amount: Prisma.Decimal;
  dueDate: Date;
  status: ChargeStatus;
  paidAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
  clinic: { name: string; isActive: boolean };
};

export const chargeSelect = {
  id: true,
  clinicId: true,
  period: true,
  planName: true,
  amount: true,
  dueDate: true,
  status: true,
  paidAt: true,
  lastReminderAt: true,
  reminderCount: true,
  clinic: { select: { name: true, isActive: true } },
} as const;

export function toChargeRow(charge: ChargeWithClinic, paidAmount: number, now: Date): ChargeRowDto {
  return {
    id: charge.id,
    clinicId: charge.clinicId,
    clinicName: charge.clinic.name,
    period: charge.period,
    planName: charge.planName,
    amount: num(charge.amount),
    paidAmount,
    dueDate: charge.dueDate.toISOString(),
    status: charge.status,
    daysOverdue: charge.status === "OVERDUE" || charge.status === "PENDING" ? daysOverdue(charge.dueDate, now) : null,
    paidAt: charge.paidAt?.toISOString() ?? null,
    clinicSuspended: !charge.clinic.isActive,
    lastReminderAt: charge.lastReminderAt?.toISOString() ?? null,
    reminderCount: charge.reminderCount,
  };
}

type PaymentRow = {
  id: string;
  chargeId: string | null;
  amount: Prisma.Decimal;
  paidAt: Date;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  source: string;
  recordedByEmail: string;
  receiptEmailStatus: string | null;
  charge: { period: string } | null;
};

export function toPaymentRow(p: PaymentRow): PaymentRowDto {
  return {
    id: p.id,
    chargeId: p.chargeId,
    period: p.charge?.period ?? null,
    amount: num(p.amount),
    paidAt: p.paidAt.toISOString(),
    method: p.method,
    reference: p.reference,
    note: p.note,
    source: p.source,
    recordedByEmail: p.recordedByEmail,
    receiptEmailStatus: p.receiptEmailStatus,
  };
}

const paymentSelect = {
  id: true,
  chargeId: true,
  amount: true,
  paidAt: true,
  method: true,
  reference: true,
  note: true,
  source: true,
  recordedByEmail: true,
  receiptEmailStatus: true,
  charge: { select: { period: true } },
} as const;

async function paidByCharge(chargeIds: string[]): Promise<Map<string, number>> {
  if (!chargeIds.length) return new Map();
  const sums = await prisma.subscriptionPayment.groupBy({
    by: ["chargeId"],
    where: { chargeId: { in: chargeIds } },
    _sum: { amount: true },
  });
  return new Map(sums.map((s) => [s.chargeId as string, num(s._sum.amount)]));
}

// ---------------------------------------------------------------------------------------------
// Pago manual
// ---------------------------------------------------------------------------------------------

export type RecordPaymentInput = {
  clinicId: string;
  period: string;
  amount: number;
  paidAt: string;
  method: PaymentMethod;
  reference?: string | null;
  note?: string | null;
  reactivate: boolean;
  sendReceipt: boolean;
  /** Permite pagar un cobro ya pagado o mas que el saldo; exige el motivo en la nota. */
  allowOverpayment?: boolean;
};

/**
 * Bloquea la fila del cobro hasta el fin de la transaccion. Dos pagos (o un pago y una anulacion) simultaneos sobre el
 * mismo cobro quedan en fila: el segundo ve el estado y la suma ya actualizados por el primero.
 */
async function lockCharge(tx: Db, chargeId: string) {
  await tx.$queryRaw`SELECT id FROM "SubscriptionCharge" WHERE id = ${chargeId} FOR UPDATE`;
}

export async function recordPayment(input: RecordPaymentInput, actor: AuditActor, now = new Date()) {
  if (!isValidPeriod(input.period)) throw new GestionError("Periodo invalido (usa AAAA-MM).", 400);
  const paidAt = parsePaidAt(input.paidAt, now);
  if (!paidAt) throw new GestionError("La fecha de pago no es valida o es futura.", 400);
  if (input.allowOverpayment && (input.note?.trim().length ?? 0) < 5) {
    throw new GestionError("Para registrar un sobrepago escribe el motivo en la nota.", 400);
  }

  // Si dos pagos crean a la vez el cobro de un periodo nuevo, uno choca con la llave unica (P2002): se reintenta una vez
  // y el reintento ya encuentra el cobro (y espera su bloqueo).
  const runOnce = () => prisma.$transaction(async (tx) => {
    const clinic = await tx.clinic.findUnique({
      where: { id: input.clinicId },
      select: {
        id: true,
        name: true,
        isActive: true,
        billingStatus: true,
        monthlyPrice: true,
        planName: true,
        billingDay: true,
        subscriptionStartedAt: true,
        suspendedAt: true,
        suspensionReason: true,
        createdAt: true,
      },
    });
    if (!clinic) throw new GestionError("Cliente no encontrado.", 404);

    let charge = await tx.subscriptionCharge.findUnique({
      where: { clinicId_period: { clinicId: clinic.id, period: input.period } },
      select: { id: true, amount: true, status: true, dueDate: true },
    });
    if (!charge) {
      // Solo se crea un cobro nuevo dentro de un rango razonable (no 5 anos adelante ni antes del alta).
      const range = paymentPeriodRange(clinic.createdAt, now);
      if (input.period < range.min) {
        throw new GestionError(`No hay cobro de ${formatPeriodLabel(input.period)} y ese periodo es anterior al alta del cliente (${formatPeriodLabel(range.min)}).`, 400);
      }
      if (input.period > range.max) {
        throw new GestionError(`El periodo ${formatPeriodLabel(input.period)} está demasiado lejos: se aceptan pagos hasta ${formatPeriodLabel(range.max)}.`, 400);
      }
      // Pago de un periodo sin cobro generado: se crea el cobro con el precio de la sede (o el monto pagado).
      const amount = clinic.monthlyPrice && Number(clinic.monthlyPrice) > 0 ? Number(clinic.monthlyPrice) : input.amount;
      charge = await tx.subscriptionCharge.upsert({
        where: { clinicId_period: { clinicId: clinic.id, period: input.period } },
        update: {},
        create: {
          clinicId: clinic.id,
          period: input.period,
          planName: clinic.planName,
          amount: new Prisma.Decimal(Math.round(amount)),
          dueDate: dueDateFor(input.period, effectiveBillingDay(clinic)),
          status: "PENDING",
        },
        select: { id: true, amount: true, status: true, dueDate: true },
      });
    }

    // Bloqueo y relectura: el estado y la suma pagada se leen DESPUES de tener la fila.
    await lockCharge(tx, charge.id);
    charge = await tx.subscriptionCharge.findUniqueOrThrow({
      where: { id: charge.id },
      select: { id: true, amount: true, status: true, dueDate: true },
    });
    const paidSoFar = num(
      (await tx.subscriptionPayment.aggregate({ where: { chargeId: charge.id }, _sum: { amount: true } }))._sum.amount
    );
    const applied = applyPayment({ amount: num(charge.amount), status: charge.status }, paidSoFar, input.amount, {
      allowOverpayment: input.allowOverpayment === true,
    });
    if (!applied.ok) throw new GestionError(applied.error, applied.status);

    const payment = await tx.subscriptionPayment.create({
      data: {
        clinicId: clinic.id,
        chargeId: charge.id,
        amount: new Prisma.Decimal(input.amount),
        paidAt,
        method: input.method,
        reference: input.reference?.trim() || null,
        note: input.note?.trim() || null,
        source: "MANUAL",
        recordedByUserId: actor.userId,
        recordedByEmail: actor.email,
      },
      select: paymentSelect,
    });

    // Pago completo -> PAID. Parcial: conserva el estado (y si el plazo ya paso, queda vencido).
    const overpaid = applied.paidTotal > num(charge.amount);
    const nextStatus: ChargeStatus = applied.fullyPaid
      ? "PAID"
      : charge.status === "PENDING" && isPastDue(charge.dueDate, now)
        ? "OVERDUE"
        : charge.status;
    await tx.subscriptionCharge.update({
      where: { id: charge.id },
      data: { status: nextStatus, paidAt: applied.fullyPaid ? (charge.status === "PAID" ? undefined : paidAt) : null },
    });

    await recordSuperAdminAction(tx, {
      actor,
      clinicId: clinic.id,
      action: "PAYMENT_RECORD",
      summary: `Pago manual de ${formatClp(input.amount)} (${PAYMENT_METHOD_LABELS[input.method]}) para ${formatPeriodLabel(input.period)}${
        applied.fullyPaid ? "" : `: pago parcial, faltan ${formatClp(applied.remaining)}`
      }${overpaid ? ` (sobrepago de ${formatClp(applied.paidTotal - num(charge.amount))})` : ""}.`,
      before: { chargeStatus: charge.status, paidSoFar },
      after: {
        chargeStatus: nextStatus,
        paidTotal: applied.paidTotal,
        paymentId: payment.id,
        reference: payment.reference,
        ...(overpaid ? { overpayment: applied.paidTotal - num(charge.amount) } : {}),
      },
      note: input.note ?? null,
    });

    await recomputePastDue(tx, clinic.id, actor);

    let reactivated = false;
    if (input.reactivate && !clinic.isActive) {
      const canceled = clinic.billingStatus === "CANCELED";
      await tx.clinic.update({
        where: { id: clinic.id },
        data: {
          isActive: true,
          suspendedAt: null,
          suspensionReason: null,
          suspensionNote: null,
          graceUntil: null,
          ...(canceled ? { billingStatus: "ACTIVE", canceledAt: null, subscriptionStartedAt: now } : {}),
        },
      });
      reactivated = true;
      await recordSuperAdminAction(tx, {
        actor,
        clinicId: clinic.id,
        action: "CLINIC_REACTIVATE",
        summary: `${clinic.name} fue reactivado al registrar un pago.`,
        before: { isActive: false, suspensionReason: clinic.suspensionReason, billingStatus: clinic.billingStatus },
        after: { isActive: true, billingStatus: canceled ? "ACTIVE" : clinic.billingStatus },
      });
    }

    return { clinicId: clinic.id, chargeId: charge.id, paymentId: payment.id, reactivated };
  });
  let result: Awaited<ReturnType<typeof runOnce>>;
  try {
    result = await runOnce();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    result = await runOnce();
  }

  let receiptEmail: EmailDeliveryStatus | null = null;
  if (input.sendReceipt) {
    const outcome = await sendPlatformNotice({
      clinicId: input.clinicId,
      variant: "comprobante",
      details: [
        { label: "Periodo", value: input.period },
        { label: "Monto pagado", value: formatClp(input.amount), emphasis: true },
        { label: "Fecha de pago", value: formatChileDate(paidAt) },
        { label: "Medio de pago", value: PAYMENT_METHOD_LABELS[input.method] },
        ...(input.reference?.trim() ? [{ label: "Referencia", value: input.reference.trim() }] : []),
      ],
    });
    receiptEmail = outcome.status;
    await prisma.subscriptionPayment.update({ where: { id: result.paymentId }, data: { receiptEmailStatus: outcome.status } });
  }

  const [payment, charge, clinic, paid] = await Promise.all([
    prisma.subscriptionPayment.findUniqueOrThrow({ where: { id: result.paymentId }, select: paymentSelect }),
    prisma.subscriptionCharge.findUniqueOrThrow({ where: { id: result.chargeId }, select: chargeSelect }),
    prisma.clinic.findUniqueOrThrow({ where: { id: result.clinicId }, select: { isActive: true, billingStatus: true } }),
    paidByCharge([result.chargeId]),
  ]);
  return {
    payment: toPaymentRow(payment),
    charge: toChargeRow(charge, paid.get(result.chargeId) ?? 0, now),
    clinic: { status: clinic.billingStatus, isActive: clinic.isActive },
    reactivated: result.reactivated,
    receiptEmail,
  };
}

// ---------------------------------------------------------------------------------------------
// Recordatorio y anulacion
// ---------------------------------------------------------------------------------------------

export async function remindCharge(chargeId: string, actor: AuditActor, now = new Date()) {
  const charge = await prisma.subscriptionCharge.findUnique({ where: { id: chargeId }, select: chargeSelect });
  if (!charge) throw new GestionError("Cobro no encontrado.", 404);
  const check = canRemind(charge, now);
  if (!check.ok) throw new GestionError(check.error, 409);

  // Se "reserva" el envio con una condicion en la base: dos clics seguidos no envian dos correos.
  const cutoff = new Date(now.getTime() - REMINDER_WINDOW_MS);
  const claim = await prisma.subscriptionCharge.updateMany({
    where: {
      id: chargeId,
      status: { in: ["PENDING", "OVERDUE"] },
      OR: [{ lastReminderAt: null }, { lastReminderAt: { lte: cutoff } }],
    },
    data: { lastReminderAt: now, reminderCount: { increment: 1 } },
  });
  if (claim.count === 0) throw new GestionError("Ya se envio un recordatorio de este cobro en las ultimas 24 horas.", 409);

  const paid = (await paidByCharge([chargeId])).get(chargeId) ?? 0;
  const pending = Math.max(0, num(charge.amount) - paid);
  const outcome = await sendPlatformNotice({
    clinicId: charge.clinicId,
    variant: "recordatorio",
    details: [
      { label: "Periodo", value: charge.period },
      { label: "Monto pendiente", value: formatClp(pending), emphasis: true },
      { label: "Vencimiento", value: formatChileDate(charge.dueDate) },
    ],
  });

  if (outcome.status === "FALLIDO") {
    // No se pudo enviar: se libera la ventana de 24 h para poder reintentar.
    await prisma.subscriptionCharge.update({
      where: { id: chargeId },
      data: { lastReminderAt: charge.lastReminderAt, reminderCount: charge.reminderCount },
    });
  }
  await recordSuperAdminAction(prisma, {
    actor,
    clinicId: charge.clinicId,
    action: "CHARGE_REMIND",
    summary: `Recordatorio de pago de ${formatPeriodLabel(charge.period)} ${outcome.status === "FALLIDO" ? "no se pudo enviar" : outcome.status === "SIMULADO" ? "enviado (simulado)" : "enviado"}.`,
    after: { chargeId, email: outcome.status, to: outcome.to.length },
  });
  return {
    email: outcome.status,
    error: outcome.error,
    lastReminderAt: outcome.status === "FALLIDO" ? charge.lastReminderAt?.toISOString() ?? null : now.toISOString(),
  };
}

export async function voidCharge(chargeId: string, reason: string, actor: AuditActor, now = new Date()) {
  const id = await prisma.$transaction(async (tx) => {
    // Mismo bloqueo que recordPayment: un pago no puede colarse entre la revision y la anulacion.
    await lockCharge(tx, chargeId);
    const charge = await tx.subscriptionCharge.findUnique({
      where: { id: chargeId },
      select: { id: true, clinicId: true, period: true, status: true, _count: { select: { payments: true } } },
    });
    if (!charge) throw new GestionError("Cobro no encontrado.", 404);
    const check = canVoidCharge(charge, charge._count.payments);
    if (!check.ok) throw new GestionError(check.error, 409);
    const res = await tx.subscriptionCharge.updateMany({
      where: { id: charge.id, status: { in: ["PENDING", "OVERDUE"] } },
      data: { status: "VOID", voidedAt: now, voidReason: reason },
    });
    if (res.count === 0) throw new GestionError("El cobro cambio mientras se anulaba. Recarga e intenta de nuevo.", 409);
    await recordSuperAdminAction(tx, {
      actor,
      clinicId: charge.clinicId,
      action: "CHARGE_VOID",
      summary: `Se anuló el cobro de ${formatPeriodLabel(charge.period)}.`,
      before: { status: charge.status },
      after: { status: "VOID", chargeId: charge.id },
      note: reason,
    });
    await recomputePastDue(tx, charge.clinicId, actor);
    return charge.id;
  });
  const charge = await prisma.subscriptionCharge.findUniqueOrThrow({ where: { id }, select: chargeSelect });
  return toChargeRow(charge, 0, now);
}

// ---------------------------------------------------------------------------------------------
// Lecturas
// ---------------------------------------------------------------------------------------------

export async function getClinicCharges(clinicId: string, now = new Date()) {
  const [charges, payments] = await Promise.all([
    prisma.subscriptionCharge.findMany({ where: { clinicId }, orderBy: { period: "desc" }, select: chargeSelect, take: 120 }),
    prisma.subscriptionPayment.findMany({ where: { clinicId }, orderBy: { paidAt: "desc" }, select: paymentSelect, take: 200 }),
  ]);
  const paid = await paidByCharge(charges.map((c) => c.id));
  return {
    charges: charges.map((c) => toChargeRow(c, paid.get(c.id) ?? 0, now)),
    payments: payments.map(toPaymentRow),
  };
}

export type BillingFilter = "todos" | "vencidos" | "proximos" | "pagados";

export async function getBillingBoard(
  params: { filtro: BillingFilter; q: string; page: number; pageSize: number },
  now = new Date()
): Promise<BillingBoardDto> {
  const currentPeriod = periodOf(now);
  const monthStart = periodStart(currentPeriod);
  const nextMonthStart = periodStart(shiftPeriod(currentPeriod, 1));
  const in7 = new Date(now.getTime() + 7 * DAY_MS);
  const todayStart = chileLocalToDate(chileDateString(now), "00:00");

  const q = params.q.trim();
  const clinicWhere: Prisma.ClinicWhereInput | undefined = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { taxId: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
        ],
      }
    : undefined;
  const base: Prisma.SubscriptionChargeWhereInput = clinicWhere ? { clinic: clinicWhere } : {};
  const proximosWhere: Prisma.SubscriptionChargeWhereInput = { status: "PENDING", dueDate: { gte: todayStart, lte: in7 } };
  const filterWhere: Record<BillingFilter, Prisma.SubscriptionChargeWhereInput> = {
    todos: {},
    vencidos: { status: "OVERDUE" },
    proximos: proximosWhere,
    pagados: { status: "PAID" },
  };
  const where: Prisma.SubscriptionChargeWhereInput = { ...base, ...filterWhere[params.filtro] };
  const orderBy: Prisma.SubscriptionChargeOrderByWithRelationInput[] =
    params.filtro === "vencidos" || params.filtro === "proximos"
      ? [{ dueDate: "asc" }, { id: "asc" }]
      : [{ dueDate: "desc" }, { id: "asc" }];

  const [rows, total, cTodos, cVencidos, cProximos, cPagados] = await Promise.all([
    prisma.subscriptionCharge.findMany({
      where,
      orderBy,
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      select: chargeSelect,
    }),
    prisma.subscriptionCharge.count({ where }),
    prisma.subscriptionCharge.count({ where: base }),
    prisma.subscriptionCharge.count({ where: { ...base, status: "OVERDUE" } }),
    prisma.subscriptionCharge.count({ where: { ...base, ...proximosWhere } }),
    prisma.subscriptionCharge.count({ where: { ...base, status: "PAID" } }),
  ]);

  // KPI globales (sin filtro de busqueda).
  const [collected, expected, open, suspendedForNonPayment] = await Promise.all([
    prisma.subscriptionPayment.aggregate({ where: { paidAt: { gte: monthStart, lt: nextMonthStart } }, _sum: { amount: true } }),
    prisma.subscriptionCharge.aggregate({ where: { period: currentPeriod, status: { not: "VOID" } }, _sum: { amount: true } }),
    prisma.subscriptionCharge.findMany({
      where: { status: { in: ["PENDING", "OVERDUE"] } },
      select: { id: true, clinicId: true, amount: true, dueDate: true, status: true },
    }),
    prisma.clinic.count({ where: { isActive: false, suspensionReason: "FALTA_PAGO" } }),
  ]);
  const paidOpen = await paidByCharge(open.map((c) => c.id));
  const remaining = (c: { id: string; amount: Prisma.Decimal }) => Math.max(0, num(c.amount) - (paidOpen.get(c.id) ?? 0));

  const due7 = open.filter((c) => c.status === "PENDING" && c.dueDate >= todayStart && c.dueDate <= in7);
  const overdue = open.filter((c) => c.status === "OVERDUE");

  // Proximas 6 semanas desde el lunes de esta semana. Solo cobros PENDIENTES: lo vencido ya esta en kpis.overdueAmount
  // (la grafica lo muestra como una barra aparte) y asi no se cuenta dos veces.
  const firstWeek = weekStartOf(now);
  const weeks = Array.from({ length: 6 }, (_, i) => addDaysToDateString(firstWeek, i * 7));
  const weekly = weeks.map((weekStart) => ({ weekStart, amount: 0 }));
  for (const c of open) {
    if (c.status !== "PENDING") continue;
    const key = weekStartOf(c.dueDate);
    const slot = weekly.find((w) => w.weekStart === key);
    if (slot) slot.amount += remaining(c);
  }

  const paidRows = await paidByCharge(rows.map((r) => r.id));
  return {
    kpis: {
      collectedThisMonth: num(collected._sum.amount),
      expectedThisMonth: num(expected._sum.amount),
      dueNext7Days: due7.reduce((s, c) => s + remaining(c), 0),
      dueNext7DaysClients: new Set(due7.map((c) => c.clinicId)).size,
      overdueAmount: overdue.reduce((s, c) => s + remaining(c), 0),
      overdueClients: new Set(overdue.map((c) => c.clinicId)).size,
      suspendedForNonPayment,
    },
    counts: { todos: cTodos, vencidos: cVencidos, proximos: cProximos, pagados: cPagados },
    rows: rows.map((r) => toChargeRow(r, paidRows.get(r.id) ?? 0, now)),
    total,
    page: params.page,
    pageSize: params.pageSize,
    weekly,
  };
}
