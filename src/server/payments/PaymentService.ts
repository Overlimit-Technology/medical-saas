import { Prisma, type Payment } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canMoveTo, paymentEventKey, PAYMENT_STATUS_LABEL, type PaymentStatus, type ProviderKey } from "@/lib/payments/rules";
import { formatCLP } from "@/lib/format/clp";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";
import { sendEmail } from "@/server/notifications/email";
import { addPayments } from "@/server/cash/CashService";
import { appOrigin, clinicPaymentProvider, providerForConnection } from "./connections";
import { onlineShift, SYSTEM_USER } from "./onlineCash";
import { PaymentProviderError, type RemotePayment } from "./types";

/**
 * 3.1 · Cobros en línea de punta a punta: crear el enlace, recibir el resultado (webhook, retorno o consulta),
 * registrarlo una sola vez en la caja «Pagos en línea» y en la ficha (venta del paciente), y mandar el comprobante.
 */
export class PaymentError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "PaymentError";
  }
}

export const logPaymentEvent = async (paymentId: string | null, provider: string, type: string, payload: unknown, providerEventId?: string) => {
  try {
    await prisma.paymentEvent.create({ data: { paymentId, provider, type, payload: payload as Prisma.InputJsonValue, providerEventId: providerEventId ?? null } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
};

export type CreateOnlinePaymentInput = {
  clinicId: string;
  purpose: "DEBT" | "DEPOSIT";
  amount: number;
  title: string;
  saleId?: string | null;
  appointmentId?: string | null;
  patientId?: string | null;
  payerEmail?: string | null;
  /** Ruta de la app a la que vuelve el paciente (por ejemplo /portal/<sede>/pagos). */
  returnPath: string;
  expiresAt?: Date | null;
  idempotencyKey: string;
  createdById?: string | null;
};

const logEvent = logPaymentEvent;

/** Crea (o devuelve, si la clave ya existe) un cobro en línea con el proveedor conectado de la sede. */
export async function createOnlinePayment(input: CreateOnlinePaymentInput) {
  const existing = await prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.clinicId !== input.clinicId) throw new PaymentError("Clave de cobro no válida.");
    return existing;
  }
  const amount = Math.round(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new PaymentError("El monto no es válido.");
  const active = await clinicPaymentProvider(input.clinicId);
  if (!active) throw new PaymentError("La clínica no tiene pagos en línea. Puedes pagar en recepción.", 409);
  const origin = appOrigin();
  let payment: Payment;
  try {
    payment = await prisma.payment.create({
      data: {
        clinicId: input.clinicId,
        provider: active.connection.provider,
        connectionId: active.connection.id,
        channel: "ONLINE",
        purpose: input.purpose,
        saleId: input.saleId ?? null,
        appointmentId: input.appointmentId ?? null,
        patientId: input.patientId ?? null,
        amount,
        title: input.title.slice(0, 200),
        idempotencyKey: input.idempotencyKey,
        expiresAt: input.expiresAt ?? null,
        createdById: input.createdById ?? null,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (winner) return winner;
    }
    throw error;
  }
  const returnUrl = `${origin}/pago/retorno/${payment.id}?volver=${encodeURIComponent(input.returnPath)}`;
  try {
    const charge = await active.provider.createOnlineCharge({
      reference: payment.id,
      amount,
      title: input.title,
      payerEmail: input.payerEmail ?? null,
      notificationUrl: `${origin}/api/payments/webhook/${active.connection.provider}?clinic=${encodeURIComponent(input.clinicId)}`,
      returnUrl,
      expiresAt: input.expiresAt ?? null,
      idempotencyKey: `pref_${payment.id}`,
    });
    await logEvent(payment.id, payment.provider, "CHARGE_CREATED", { externalId: charge.externalId });
    return prisma.payment.update({ where: { id: payment.id }, data: { externalId: charge.externalId, checkoutUrl: charge.checkoutUrl, returnUrl: input.returnPath } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear el pago.";
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "CANCELLED" } });
    await logEvent(payment.id, payment.provider, "CHARGE_ERROR", { error: message.slice(0, 300) });
    throw new PaymentError(error instanceof PaymentProviderError ? error.message : "No pudimos abrir el pago en línea. Intenta de nuevo o paga en recepción.", 502);
  }
}

/**
 * Aplica lo que dice el proveedor sobre un pago. Idempotente: el mismo estado del mismo pago se procesa una vez,
 * y el registro en caja ocurre una sola vez (Payment.salePaymentId).
 */
export async function applyRemotePayment(provider: ProviderKey | string, clinicId: string, remote: RemotePayment, source: "WEBHOOK" | "RETURN" | "POLL" | "SIMULATED") {
  if (!remote.reference) return { ok: false as const, reason: "sin referencia" };
  const payment = await prisma.payment.findFirst({ where: { id: remote.reference, clinicId } });
  if (!payment) {
    await logEvent(null, String(provider), "UNKNOWN_REFERENCE", { reference: remote.reference, externalPaymentId: remote.externalPaymentId, source });
    return { ok: false as const, reason: "desconocido" };
  }
  const fresh = await logEvent(payment.id, payment.provider, `STATUS_${remote.status}`, { source, externalPaymentId: remote.externalPaymentId, status: remote.status, amount: remote.amount }, paymentEventKey(payment.provider, remote.externalPaymentId, remote.status));
  if (!fresh) return { ok: true as const, duplicate: true, payment };

  const from = payment.status as PaymentStatus;
  const to = remote.status;
  if (to === "APPROVED" && remote.amount !== payment.amount) {
    await logEvent(payment.id, payment.provider, "AMOUNT_MISMATCH", { expected: payment.amount, got: remote.amount });
    return { ok: false as const, reason: "monto distinto", payment };
  }
  if (!canMoveTo(from, to) && !(to === "APPROVED" && from === "APPROVED")) return { ok: true as const, duplicate: true, payment };

  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: to === "APPROVED" && from === "APPROVED" ? from : to,
      externalPaymentId: remote.externalPaymentId || payment.externalPaymentId,
      methodDetail: remote.methodDetail ?? payment.methodDetail,
      last4: remote.last4 ?? payment.last4,
      authCode: remote.authCode ?? payment.authCode,
      approvedAt: to === "APPROVED" ? remote.approvedAt ?? new Date() : payment.approvedAt,
    },
  });
  if (to === "APPROVED") {
    await recordApprovedInCash(updated);
    await sendReceipt(updated.id).catch((error) => console.error("[payments] comprobante", error instanceof Error ? error.message : error));
    await AuditService.log("payments.approved", SYSTEM_USER, `payment=${updated.id} provider=${updated.provider} amount=${updated.amount} source=${source}`);
    // 3.3: mismo paciente, monto y deuda en menos de 10 minutos = alerta en caja.
    if (from !== "APPROVED") {
      const { flagDuplicate } = await import("./RefundService");
      await flagDuplicate(updated.id).catch((error) => console.error("[payments] duplicado", error instanceof Error ? error.message : error));
    }
  }
  await publish(clinicId, "cash", updated.saleId ?? updated.id);
  return { ok: true as const, duplicate: false, payment: updated };
}

/** Registra el pago aprobado en la caja «Pagos en línea». Un abono sin venta crea la venta de la cita. */
export async function recordApprovedInCash(payment: Payment) {
  if (payment.salePaymentId) return;
  const shift = await onlineShift(payment.clinicId);
  const session = { userId: SYSTEM_USER, clinicId: payment.clinicId, role: "SYSTEM", permissions: [] as string[] };
  let saleId = payment.saleId;
  if (!saleId) saleId = await createDepositSale(payment);
  try {
    await addPayments(session, { saleId, shiftId: shift.id, payments: [{ method: "ONLINE", amount: payment.amount, reference: payment.externalPaymentId ?? payment.id }] }, { skipShiftCheck: true });
    const row = await prisma.salePayment.findFirst({ where: { saleId, method: "ONLINE", reference: payment.externalPaymentId ?? payment.id }, orderBy: { createdAt: "desc" }, select: { id: true } });
    await prisma.payment.update({ where: { id: payment.id }, data: { saleId, salePaymentId: row?.id ?? "applied" } });
  } catch (error) {
    // El dinero ya está en la cuenta de la clínica, pero la deuda estaba pagada o anulada: queda para revisar (3.3).
    const message = error instanceof Error ? error.message : "error";
    await prisma.payment.update({ where: { id: payment.id }, data: { saleId, salePaymentId: "unapplied" } });
    await logEvent(payment.id, payment.provider, "UNAPPLIED", { error: message.slice(0, 300) });
    await AuditService.log("payments.unapplied", SYSTEM_USER, `payment=${payment.id} sale=${saleId}`);
  }
}

async function createDepositSale(payment: Payment): Promise<string> {
  const appointment = payment.appointmentId
    ? await prisma.appointment.findFirst({ where: { id: payment.appointmentId, clinicId: payment.clinicId }, select: { id: true, doctorId: true, patientId: true } })
    : null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const sale = await prisma.$transaction(async (tx) => {
        const last = await tx.sale.aggregate({ where: { clinicId: payment.clinicId }, _max: { number: true } });
        return tx.sale.create({
          data: {
            clinicId: payment.clinicId,
            number: (last._max.number ?? 0) + 1,
            kind: appointment ? "APPOINTMENT" : "PATIENT",
            patientId: payment.patientId ?? appointment?.patientId ?? null,
            appointmentId: appointment?.id ?? null,
            doctorId: appointment?.doctorId ?? null,
            subtotal: payment.amount,
            total: payment.amount,
            balance: payment.amount,
            status: "OPEN",
            notes: "Abono pagado en línea al reservar.",
            createdById: SYSTEM_USER,
            items: { create: [{ treatmentId: null, description: payment.title || "Abono de reserva", quantity: 1, unitPrice: payment.amount, total: payment.amount, doctorId: appointment?.doctorId ?? null }] },
          },
          select: { id: true },
        });
      });
      return sale.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 3) continue;
      throw error;
    }
  }
  throw new PaymentError("No se pudo registrar el abono.", 500);
}

/** Comprobante por correo al paciente (una vez). */
export async function sendReceipt(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.receiptSentAt || payment.status !== "APPROVED" || !payment.patientId) return false;
  const [patient, clinic] = await Promise.all([
    prisma.patient.findFirst({ where: { id: payment.patientId, clinicId: payment.clinicId }, select: { firstName: true, email: true } }),
    prisma.clinic.findUnique({ where: { id: payment.clinicId }, select: { name: true } }),
  ]);
  if (!patient?.email) return false;
  const when = (payment.approvedAt ?? new Date()).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "long", timeStyle: "short", hourCycle: "h23" });
  const lines = [
    `Hola ${patient.firstName}:`,
    `Recibimos tu pago en ${clinic?.name ?? "la clínica"}.`,
    `Concepto: ${payment.title || "Pago"}`,
    `Monto: ${formatCLP(payment.amount)}`,
    `Fecha: ${when}`,
    `N.º de operación: ${payment.externalPaymentId ?? payment.id}`,
    `Estado: ${PAYMENT_STATUS_LABEL.APPROVED}`,
  ];
  const html = `<div style="font-family:Lexend,Arial,sans-serif;color:#0f172a"><h2 style="font-family:Syne,Arial,sans-serif">Comprobante de pago</h2>${lines.map((l) => `<p style="margin:4px 0">${escapeHtml(l)}</p>`).join("")}<p style="color:#64748b;font-size:12px">El pago se hizo directo a la cuenta de la clínica. Guarda este correo como comprobante.</p></div>`;
  const res = await sendEmail({ origin: appOrigin(), to: patient.email, subject: `Comprobante de pago · ${clinic?.name ?? "Zensya"}`, html, text: lines.join("\n") });
  if (res.ok) await prisma.payment.update({ where: { id: payment.id }, data: { receiptSentAt: new Date() } });
  return res.ok;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Concilia un pago pendiente consultando al proveedor (por si el webhook no llegó). */
export async function syncPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "PENDING" || !payment.connectionId) return payment;
  const conn = await prisma.paymentConnection.findUnique({ where: { id: payment.connectionId } });
  if (!conn || conn.status !== "CONNECTED") return payment;
  const provider = await providerForConnection(conn);
  const remotes = await provider.findByReference(payment.id).catch(() => []);
  const best = remotes.find((r) => r.status === "APPROVED") ?? remotes[0];
  if (best) await applyRemotePayment(payment.provider, payment.clinicId, best, "POLL");
  else if (payment.expiresAt && payment.expiresAt < new Date()) await prisma.payment.updateMany({ where: { id: payment.id, status: "PENDING" }, data: { status: "EXPIRED" } });
  return prisma.payment.findUnique({ where: { id: paymentId } });
}
