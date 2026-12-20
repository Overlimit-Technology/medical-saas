import { prisma } from "@/lib/prisma";
import { formatCLP } from "@/lib/format/clp";
import { DUPLICATE_WINDOW_MS, isDuplicatePayment, refundAmount, refundKey, statusAfterRefund, type PaymentStatus } from "@/lib/payments/rules";
import { AuditService } from "@/server/audit/AuditService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { publish } from "@/server/realtime/bus";
import { providerForConnection } from "./connections";
import { onlineShift, SYSTEM_USER } from "./onlineCash";
import { logPaymentEvent, PaymentError } from "./PaymentService";

/**
 * 3.3 · Devoluciones de pagos en línea (total o parcial) y alertas de pagos duplicados.
 * Todo lo que mueve dinero es solo de ADMIN: las rutas lo exigen antes de llamar aquí.
 */

async function alertAdmins(clinicId: string, title: string, message: string) {
  try {
    await InternalAlertsService.createAndDispatch({
      origin: "",
      clinicId,
      actorUserId: SYSTEM_USER,
      actorRole: "ADMIN",
      eventType: "CUSTOM",
      title,
      message,
      targetRoles: ["ADMIN"],
      includeActor: false,
      dispatchEmail: false,
    } as never);
  } catch {
    // El aviso es un extra.
  }
}

/** Devuelve un pago en línea por el proveedor y deja la devolución en la caja «Pagos en línea». */
export async function refundOnlinePayment(input: { clinicId: string; actorId: string; paymentId: string; amount: number | null; reason: string; req?: Request }) {
  const reason = input.reason.trim().slice(0, 300);
  if (!reason) throw new PaymentError("Escribe el motivo de la devolución.");
  const payment = await prisma.payment.findFirst({ where: { id: input.paymentId, clinicId: input.clinicId } });
  if (!payment) throw new PaymentError("Pago no encontrado.", 404);
  if (!payment.externalPaymentId || !payment.connectionId) throw new PaymentError("Este pago no se puede devolver en línea.", 409);
  const check = refundAmount(payment, input.amount);
  if (!check.ok) throw new PaymentError(check.error, 409);
  const conn = await prisma.paymentConnection.findUnique({ where: { id: payment.connectionId } });
  if (!conn || conn.status !== "CONNECTED") throw new PaymentError("La cuenta del proveedor está desconectada. Vuelve a conectarla en Configuración › Pagos.", 409);
  const provider = await providerForConnection(conn);
  const full = check.amount === payment.amount - payment.refundedAmount;
  const result = await provider.refund(payment.externalPaymentId, full && payment.refundedAmount === 0 ? null : check.amount, refundKey(payment.id, payment.refundedAmount, check.amount));
  const record = await prisma.paymentRefundRecord.create({
    data: { clinicId: input.clinicId, paymentId: payment.id, amount: result.amount || check.amount, externalRefundId: result.externalRefundId, status: result.status, reason, createdById: input.actorId },
  });
  await logPaymentEvent(payment.id, payment.provider, `REFUND_${result.status}`, { amount: record.amount, externalRefundId: result.externalRefundId });
  if (result.status === "REJECTED") throw new PaymentError("El proveedor rechazó la devolución. Revisa el pago en tu cuenta del proveedor.", 502);

  const refunded = payment.refundedAmount + record.amount;
  const updated = await prisma.payment.update({ where: { id: payment.id }, data: { refundedAmount: refunded, status: statusAfterRefund(payment.amount, refunded) } });
  const cashRefundId = await recordRefundInCash(updated.clinicId, updated.saleId, updated.salePaymentId, record.amount, reason, input.actorId);
  if (cashRefundId) await prisma.paymentRefundRecord.update({ where: { id: record.id }, data: { cashRefundId } });
  await AuditService.record(
    { clinicId: input.clinicId, actorId: input.actorId, module: "caja", action: "payment_refund", summary: `Devolvió ${formatCLP(record.amount)} de un pago en línea`, entityType: "payment", entityId: payment.id, detail: JSON.stringify({ reason, provider: payment.provider }) },
    input.req
  );
  await alertAdmins(input.clinicId, "Devolución en línea", `Se devolvieron ${formatCLP(record.amount)} por ${payment.provider === "mercadopago" ? "Mercado Pago" : payment.provider}. Motivo: ${reason}`);
  await publish(input.clinicId, "cash", updated.saleId ?? updated.id);
  return { payment: updated, refund: record };
}

/** La devolución queda como movimiento de la caja en línea (no toca el efectivo de recepción). */
async function recordRefundInCash(clinicId: string, saleId: string | null, salePaymentId: string | null, amount: number, reason: string, actorId: string): Promise<string | null> {
  if (!saleId || !salePaymentId || salePaymentId === "unapplied") return null;
  const shift = await onlineShift(clinicId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} FOR UPDATE`;
    const sale = await tx.sale.findFirst({ where: { id: saleId, clinicId }, include: { refunds: { select: { amount: true } } } });
    if (!sale || sale.status === "VOIDED") return null;
    const before = sale.refunds.reduce((a, r) => a + r.amount, 0);
    const value = Math.min(amount, Math.max(0, sale.paidTotal - before));
    if (value <= 0) return null;
    const row = await tx.refund.create({ data: { clinicId, saleId, shiftId: shift.id, amount: value, method: "ONLINE", reason: `Devolución en línea · ${reason}`.slice(0, 300), authorizedById: actorId, createdById: actorId } });
    await tx.sale.update({ where: { id: saleId }, data: { status: before + value >= sale.paidTotal ? "REFUNDED" : sale.status } });
    return row.id;
  });
}

/** Al aprobarse un pago, busca otro igual en los últimos 10 minutos y avisa en caja. */
export async function flagDuplicate(paymentId: string) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || !p.patientId || !p.approvedAt || p.duplicateOfId) return null;
  const since = new Date(p.approvedAt.getTime() - DUPLICATE_WINDOW_MS);
  const candidates = await prisma.payment.findMany({
    where: {
      clinicId: p.clinicId,
      patientId: p.patientId,
      amount: p.amount,
      id: { not: p.id },
      status: { in: ["APPROVED", "PARTIALLY_REFUNDED"] },
      approvedAt: { gte: since },
      OR: [...(p.saleId ? [{ saleId: p.saleId }] : []), ...(p.appointmentId ? [{ appointmentId: p.appointmentId }] : [])],
    },
    orderBy: { approvedAt: "asc" },
  });
  const original = candidates.find((c) => isDuplicatePayment(p, c));
  if (!original) return null;
  await prisma.payment.update({ where: { id: p.id }, data: { duplicateOfId: original.id } });
  await logPaymentEvent(p.id, p.provider, "DUPLICATE", { of: original.id });
  await alertAdmins(p.clinicId, "Posible pago duplicado", `El mismo paciente pagó dos veces ${formatCLP(p.amount)} por la misma cuenta. Revísalo en Caja › Pagos en línea.`);
  return original.id;
}

export type OnlineAlert = { kind: "DUPLICATE" | "CANCELLED_DEPOSIT" | "UNAPPLIED"; paymentId: string; text: string };

/** Lo que Caja › Pagos en línea muestra: pagos recientes y alertas por revisar. */
export async function onlinePaymentsOverview(clinicId: string, days = 60) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.payment.findMany({
    where: { clinicId, createdAt: { gte: since }, NOT: { status: "CANCELLED", externalPaymentId: null } },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { refunds: { orderBy: { createdAt: "desc" }, select: { id: true, amount: true, status: true, reason: true, createdAt: true } } },
  });
  const patientIds = Array.from(new Set(rows.map((r) => r.patientId).filter((v): v is string => Boolean(v))));
  const appointmentIds = Array.from(new Set(rows.map((r) => r.appointmentId).filter((v): v is string => Boolean(v))));
  const [patients, appointments] = await Promise.all([
    prisma.patient.findMany({ where: { id: { in: patientIds } }, select: { id: true, firstName: true, lastName: true } }),
    prisma.appointment.findMany({ where: { id: { in: appointmentIds } }, select: { id: true, status: true, startAt: true } }),
  ]);
  const pName = new Map(patients.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
  const appt = new Map(appointments.map((a) => [a.id, a]));
  const alerts: OnlineAlert[] = [];
  for (const r of rows) {
    if (r.duplicateReviewedAt) continue;
    const who = r.patientId ? pName.get(r.patientId) ?? "Paciente" : "Paciente";
    if (r.duplicateOfId && ["APPROVED", "PARTIALLY_REFUNDED"].includes(r.status)) alerts.push({ kind: "DUPLICATE", paymentId: r.id, text: `${who} pagó dos veces ${formatCLP(r.amount)} por la misma cuenta.` });
    const a = r.appointmentId ? appt.get(r.appointmentId) : null;
    if (r.purpose === "DEPOSIT" && a?.status === "CANCELLED" && r.status === "APPROVED") alerts.push({ kind: "CANCELLED_DEPOSIT", paymentId: r.id, text: `${who} tiene un abono de ${formatCLP(r.amount)} y su cita está cancelada.` });
    if (r.salePaymentId === "unapplied" && r.status === "APPROVED") alerts.push({ kind: "UNAPPLIED", paymentId: r.id, text: `Pago de ${formatCLP(r.amount)} de ${who} recibido sobre una cuenta ya pagada o anulada.` });
  }
  return {
    alerts,
    payments: rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      purpose: r.purpose,
      status: r.status as PaymentStatus,
      amount: r.amount,
      refundedAmount: r.refundedAmount,
      title: r.title,
      patientName: r.patientId ? pName.get(r.patientId) ?? null : null,
      createdAt: r.createdAt.toISOString(),
      approvedAt: r.approvedAt?.toISOString() ?? null,
      last4: r.last4,
      methodDetail: r.methodDetail,
      refundable: Boolean(r.externalPaymentId) && ["APPROVED", "PARTIALLY_REFUNDED"].includes(r.status) ? r.amount - r.refundedAmount : 0,
      refunds: r.refunds.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
    })),
  };
}

/** Marca una alerta como revisada (queda en el registro de auditoría). */
export async function markPaymentReviewed(input: { clinicId: string; actorId: string; paymentId: string; req?: Request }) {
  const p = await prisma.payment.findFirst({ where: { id: input.paymentId, clinicId: input.clinicId }, select: { id: true, amount: true } });
  if (!p) throw new PaymentError("Pago no encontrado.", 404);
  await prisma.payment.update({ where: { id: p.id }, data: { duplicateReviewedAt: new Date() } });
  await AuditService.record({ clinicId: input.clinicId, actorId: input.actorId, module: "caja", action: "payment_reviewed", summary: `Marcó como revisado un pago en línea de ${formatCLP(p.amount)}`, entityType: "payment", entityId: p.id }, input.req);
}

/** Abono pagado en línea de una cita (para preguntar «¿Devolver el abono?» al cancelar). */
export async function appointmentDeposit(clinicId: string, appointmentId: string) {
  const p = await prisma.payment.findFirst({
    where: { clinicId, appointmentId, purpose: "DEPOSIT", status: { in: ["APPROVED", "PARTIALLY_REFUNDED"] } },
    orderBy: { approvedAt: "desc" },
    select: { id: true, amount: true, refundedAmount: true, externalPaymentId: true },
  });
  if (!p || !p.externalPaymentId || p.amount - p.refundedAmount <= 0) return null;
  return { paymentId: p.id, refundable: p.amount - p.refundedAmount };
}
