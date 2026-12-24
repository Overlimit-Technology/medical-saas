import { prisma } from "@/lib/prisma";
import { formatCLP } from "@/lib/format/clp";
import { depositAmount, expiryDecision, holdMinutes } from "@/lib/payments/deposit";
import { publish } from "@/server/realtime/bus";
import { activePaymentConnection } from "./connections";
import { createOnlinePayment, logPaymentEvent, syncPayment } from "./PaymentService";

export type DepositOption = { id: string; name: string; deposit: number };
export type DepositOptions = { holdMinutes: number; treatments: DepositOption[] };

/** 3.2 · Tratamientos con abono que se cobran al reservar. null si la sede no tiene pagos en línea. */
export async function depositOptions(clinicId: string): Promise<DepositOptions | null> {
  const conn = await activePaymentConnection(clinicId);
  if (!conn) return null;
  const [rows, clinic] = await Promise.all([
    prisma.treatment.findMany({ where: { clinicId, isActive: true, depositMode: { not: null } }, select: { id: true, name: true, price: true, depositMode: true, depositValue: true }, orderBy: { name: "asc" } }),
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { depositHoldMinutes: true } }),
  ]);
  const treatments = rows
    .map((t) => ({ id: t.id, name: t.name, deposit: depositAmount(Number(t.price), t.depositMode, t.depositValue) }))
    .filter((t) => t.deposit > 0);
  return { holdMinutes: holdMinutes(clinic?.depositHoldMinutes), treatments };
}

export type StartedDeposit = { paymentId: string; checkoutUrl: string; amount: number; holdMinutes: number; expiresAt: string };

/**
 * Abre el cobro del abono de una cita recién reservada. Si la sede no tiene pagos en línea o el tratamiento no
 * pide abono, devuelve null y la reserva sigue como siempre. Idempotente por cita.
 */
export async function startDeposit(input: { clinicId: string; appointmentId: string; treatmentId: string; returnPath: string; now?: Date }): Promise<StartedDeposit | null> {
  const options = await depositOptions(input.clinicId);
  const treatment = options?.treatments.find((t) => t.id === input.treatmentId);
  if (!options || !treatment) return null;
  const appointment = await prisma.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: input.clinicId },
    select: { id: true, patientId: true, notes: true, patient: { select: { email: true } } },
  });
  if (!appointment) return null;
  const expiresAt = new Date((input.now ?? new Date()).getTime() + options.holdMinutes * 60_000);
  const payment = await createOnlinePayment({
    clinicId: input.clinicId,
    purpose: "DEPOSIT",
    amount: treatment.deposit,
    title: `Abono ${treatment.name}`,
    appointmentId: appointment.id,
    patientId: appointment.patientId,
    payerEmail: appointment.patient.email,
    returnPath: input.returnPath,
    expiresAt,
    idempotencyKey: `dep_${appointment.id}`,
  });
  if (!payment.checkoutUrl) return null;
  const line = `Tratamiento: ${treatment.name}. Abono en línea pendiente: ${formatCLP(treatment.deposit)}.`;
  if (!(appointment.notes ?? "").includes("Abono en línea")) {
    await prisma.appointment.update({ where: { id: appointment.id }, data: { notes: [appointment.notes, line].filter(Boolean).join(" ") } });
  }
  return { paymentId: payment.id, checkoutUrl: payment.checkoutUrl, amount: payment.amount, holdMinutes: options.holdMinutes, expiresAt: (payment.expiresAt ?? expiresAt).toISOString() };
}

/**
 * Cron: abonos vencidos. Antes de liberar, pregunta al proveedor (el webhook pudo perderse). Si sigue sin pagar,
 * el pago queda «Vencido» y la cita pendiente se cancela para que la hora vuelva a estar disponible.
 */
export async function sweepExpiredDeposits(now = new Date()) {
  const rows = await prisma.payment.findMany({
    where: { purpose: "DEPOSIT", status: "PENDING", expiresAt: { lt: now } },
    select: { id: true, clinicId: true, provider: true, appointmentId: true },
    take: 200,
  });
  let expired = 0;
  let released = 0;
  for (const row of rows) {
    const fresh = await syncPayment(row.id).catch(() => null);
    if (fresh && fresh.status !== "PENDING" && fresh.status !== "EXPIRED") continue;
    const appointment = row.appointmentId ? await prisma.appointment.findUnique({ where: { id: row.appointmentId }, select: { id: true, status: true } }) : null;
    const decision = expiryDecision({ status: "PENDING", expiresAt: new Date(now.getTime() - 1) }, appointment, now);
    const changed = await prisma.payment.updateMany({ where: { id: row.id, status: { in: ["PENDING", "EXPIRED"] } }, data: { status: "EXPIRED" } });
    if (!changed.count) continue;
    expired++;
    await logPaymentEvent(row.id, row.provider, "EXPIRED", { at: now.toISOString() });
    if (decision === "EXPIRE_AND_RELEASE" && appointment) {
      const done = await prisma.appointment.updateMany({
        where: { id: appointment.id, status: "SCHEDULED" },
        data: { status: "CANCELLED", cancelledAt: now, cancelledVia: "deposit_timeout" },
      });
      if (done.count) {
        released++;
        await publish(row.clinicId, "appointments", appointment.id).catch(() => undefined);
      }
    }
  }
  return { checked: rows.length, expired, released };
}
