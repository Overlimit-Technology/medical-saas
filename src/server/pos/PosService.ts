/**
 * Flujo POS de punta a punta: enviar el cobro al terminal, recibir el resultado (webhook o
 * consulta), registrar el pago en la caja una sola vez y conciliar respuestas tardías.
 * Cada pedido y respuesta queda en PosEvent, sin datos sensibles de tarjeta.
 */
import { createHmac, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";
import { CashError, addPayments, myOpenShift, type CashSession } from "@/server/cash/CashService";
import { canUseCaja } from "@/lib/navigation";
import { POS_TIMEOUT_MS, simulatedProvider, type PosProvider, type PosResult } from "./provider";
import { activePaymentConnection, clinicPaymentProvider } from "@/server/payments/connections";

/**
 * 3.1 · Proveedor de máquinas según la conexión de pagos de la sede: Mercado Pago (Point) si está conectado
 * y ofrece terminales; si no, el simulado (desarrollo y sedes sin convenio).
 */
export async function posProvider(clinicId: string): Promise<PosProvider> {
  const active = await clinicPaymentProvider(clinicId).catch(() => null);
  const terminals = active && active.connection.provider !== "simulado" ? active.provider.terminals() : null;
  return terminals ?? simulatedProvider((result) => handleProviderResult(result, "WEBHOOK"));
}
export async function posMode(clinicId: string) {
  const conn = await activePaymentConnection(clinicId).catch(() => null);
  if (conn && conn.provider !== "simulado") return conn.provider;
  return process.env.POS_PROVIDER && process.env.POS_PROVIDER !== "simulado" ? process.env.POS_PROVIDER : "simulado";
}

const log = (transactionId: string | null, source: string, payload: unknown, providerEventId?: string) =>
  prisma.posEvent.create({ data: { transactionId, source, payload: payload as Prisma.InputJsonValue, providerEventId: providerEventId ?? null } });

function serialize(t: { id: string; status: string; message: string | null; amount: number; authCode: string | null; last4: string | null; cardType: string | null; expiresAt: Date; saleId: string; terminalId: string }) {
  return { id: t.id, status: t.status, message: t.message, amount: t.amount, authCode: t.authCode, last4: t.last4, cardType: t.cardType, expiresAt: t.expiresAt.toISOString(), saleId: t.saleId, terminalId: t.terminalId };
}

/** Envía un cobro al terminal. Con la misma clave de idempotencia devuelve el intento que ya existe. */
export async function startCharge(s: CashSession, input: { saleId: string; terminalId: string; amount: number; idempotencyKey: string }) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  const key = input.idempotencyKey?.trim();
  if (!key || key.length < 8 || key.length > 80) throw new CashError("Falta la clave del intento de cobro.");
  const existing = await prisma.posTransaction.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    if (existing.clinicId !== s.clinicId) throw new CashError("Clave de intento no válida.");
    return serialize(existing);
  }
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new CashError("El monto no es válido.");
  const [sale, terminal, shift] = await Promise.all([
    prisma.sale.findFirst({ where: { id: input.saleId, clinicId: s.clinicId }, select: { id: true, number: true, balance: true, status: true } }),
    prisma.posTerminal.findFirst({ where: { id: input.terminalId, clinicId: s.clinicId, active: true } }),
    myOpenShift(s),
  ]);
  if (!sale) throw new CashError("Cobro no encontrado.", "NOT_FOUND");
  if (!terminal) throw new CashError("Terminal no encontrado.", "NOT_FOUND");
  if (!shift) throw new CashError("No hay una caja abierta. Abre la caja para cobrar.", "NO_SHIFT");
  if (sale.status === "VOIDED" || sale.status === "REFUNDED") throw new CashError("Este cobro está anulado o devuelto.", "CONFLICT");
  if (amount > sale.balance) throw new CashError("El monto supera el saldo pendiente del cobro.");
  const busy = await prisma.posTransaction.findFirst({ where: { terminalId: terminal.id, status: "PENDING", expiresAt: { gt: new Date() } }, select: { id: true } });
  if (busy) throw new CashError("Ese terminal está esperando otro pago. Espera a que termine o elige otro terminal.", "CONFLICT");

  let tx;
  try {
    tx = await prisma.posTransaction.create({
      data: { clinicId: s.clinicId, saleId: sale.id, terminalId: terminal.id, shiftId: shift.id, amount, idempotencyKey: key, expiresAt: new Date(Date.now() + POS_TIMEOUT_MS), createdById: s.userId },
    });
  } catch (error) {
    // Doble clic: otro pedido con la misma clave ganó la carrera.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await prisma.posTransaction.findUnique({ where: { idempotencyKey: key } });
      if (winner) return serialize(winner);
    }
    throw error;
  }
  const request = { terminalId: terminal.providerTerminalId, amount, reference: `sale:${sale.number}`, idempotencyKey: key };
  await log(tx.id, "REQUEST", request);
  try {
    const { providerId } = await (await posProvider(s.clinicId)).charge(request);
    tx = await prisma.posTransaction.update({ where: { id: tx.id }, data: { providerId } });
    await log(tx.id, "RESPONSE", { providerId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error de comunicación con el terminal.";
    tx = await prisma.posTransaction.update({ where: { id: tx.id }, data: { status: "ERROR", message: "No pudimos comunicarnos con la máquina. Revisa que esté encendida y con internet." } });
    await log(tx.id, "RESPONSE", { error: message });
  }
  await AuditService.log("pos.charge.start", s.userId, `tx=${tx.id} sale=${sale.id} terminal=${terminal.id} amount=${amount}`);
  await publish(s.clinicId, "pos", tx.id);
  return serialize(tx);
}

/**
 * Resultado del proveedor (webhook, consulta o simulador). Idempotente: un evento repetido no
 * cambia nada, y el pago en caja se registra una sola vez (SalePayment.posTransactionId es único).
 * Un "aprobado" que llega después de un timeout se concilia igual.
 */
export async function handleProviderResult(result: PosResult, source: "WEBHOOK" | "POLL") {
  const tx = await prisma.posTransaction.findUnique({ where: { providerId: result.providerId } });
  if (!tx) {
    await log(null, source, { unknownProviderId: result.providerId, status: result.status });
    return { ok: false as const, reason: "unknown" };
  }
  try {
    await log(tx.id, source, { status: result.status, message: result.message ?? null, authCode: result.authCode ?? null, last4: result.last4 ?? null, cardType: result.cardType ?? null }, `${source === "POLL" ? "poll_" : ""}${result.eventId}`);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: true as const, duplicate: true };
    throw error;
  }
  if (tx.status === "APPROVED" || tx.status === "REVERSED") return { ok: true as const, duplicate: true };
  // Solo se avanza desde PENDING o TIMEOUT (respuesta tardía); un final distinto no se pisa.
  const moved = await prisma.posTransaction.updateMany({
    where: { id: tx.id, status: { in: ["PENDING", "TIMEOUT"] } },
    data: { status: result.status, message: result.message ?? null, authCode: result.authCode ?? null, last4: result.last4 ?? null, cardType: result.cardType ?? null },
  });
  if (!moved.count) return { ok: true as const, duplicate: true };

  if (result.status === "APPROVED") {
    const session: CashSession = { userId: tx.createdById, clinicId: tx.clinicId, role: "SYSTEM", permissions: [] };
    try {
      await addPayments(
        session,
        { saleId: tx.saleId, shiftId: tx.shiftId, payments: [{ method: result.cardType === "CREDIT" ? "CREDIT" : "DEBIT", amount: tx.amount, reference: result.authCode ?? null, posTransactionId: tx.id }] },
        { skipShiftCheck: true },
      );
      if (tx.status === "TIMEOUT") await AuditService.log("pos.charge.late-approval", tx.createdById, `tx=${tx.id} sale=${tx.saleId}`);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        // El dinero se cobró en la máquina pero no se pudo aplicar al cobro (p. ej. ya estaba pagado): queda marcado para revisar.
        await prisma.posTransaction.update({ where: { id: tx.id }, data: { message: `Aprobado en la máquina, pero no se pudo aplicar al cobro: ${error instanceof Error ? error.message : "error"}. Revisar y devolver si corresponde.` } });
        await AuditService.log("pos.charge.unapplied", tx.createdById, `tx=${tx.id} sale=${tx.saleId}`);
      }
    }
  }
  await publish(tx.clinicId, "pos", tx.id);
  await publish(tx.clinicId, "cash", tx.saleId);
  return { ok: true as const, duplicate: false };
}

/** Estado de un intento. Si venció sin respuesta, consulta al proveedor y, si sigue pendiente, lo marca TIMEOUT. */
export async function chargeStatus(s: CashSession, id: string) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  let tx = await prisma.posTransaction.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!tx) throw new CashError("Intento de cobro no encontrado.", "NOT_FOUND");
  if (tx.status === "PENDING" && tx.providerId) {
    const remote = await (await posProvider(s.clinicId)).status(tx.providerId).catch(() => null);
    if (remote) {
      await handleProviderResult(remote, "POLL");
    } else if (tx.expiresAt <= new Date()) {
      await prisma.posTransaction.updateMany({ where: { id: tx.id, status: "PENDING" }, data: { status: "TIMEOUT", message: "La máquina no respondió a tiempo. Si el paciente sí pagó, el cobro se registrará solo cuando llegue la confirmación." } });
      await log(tx.id, "SYSTEM", { timeout: true });
      await publish(tx.clinicId, "pos", tx.id);
    }
    tx = (await prisma.posTransaction.findUnique({ where: { id: tx.id } })) ?? tx;
  }
  return serialize(tx);
}

/** Cancela la espera de un intento pendiente (la secretaria decide cambiar de medio de pago). */
export async function cancelCharge(s: CashSession, id: string) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  // 3.1: si el proveedor permite cancelar en la máquina (Mercado Pago Point), se le avisa.
  const pending = await prisma.posTransaction.findFirst({ where: { id, clinicId: s.clinicId, status: "PENDING" }, select: { providerId: true } });
  const provider = pending?.providerId ? await posProvider(s.clinicId) : null;
  if (pending?.providerId && provider && "cancel" in provider && typeof provider.cancel === "function") {
    const res = await (provider.cancel as (id: string) => Promise<{ ok: boolean; message?: string }>)(pending.providerId).catch(() => ({ ok: false }));
    await log(id, "RESPONSE", { cancel: res });
  }
  const moved = await prisma.posTransaction.updateMany({ where: { id, clinicId: s.clinicId, status: "PENDING" }, data: { status: "TIMEOUT", message: "Se dejó de esperar. Si el pago se aprueba en la máquina, se registrará solo." } });
  if (moved.count) {
    await log(id, "SYSTEM", { cancelledBy: s.userId });
    await publish(s.clinicId, "pos", id);
  }
  return chargeStatus(s, id);
}

/** Reversa de un pago con tarjeta aprobado (solo en el turno abierto donde se cobró). */
export async function reverseCharge(s: CashSession, id: string) {
  if (s.role !== "ADMIN" && s.isSuperAdmin !== true) throw new CashError("La reversa de un pago con tarjeta la hace un Administrador.", "AUTH_REQUIRED");
  const tx = await prisma.posTransaction.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!tx) throw new CashError("Transacción no encontrada.", "NOT_FOUND");
  if (tx.status !== "APPROVED" || !tx.providerId) throw new CashError("Solo se puede reversar un pago aprobado.", "CONFLICT");
  const res = await (await posProvider(s.clinicId)).reverse(tx.providerId);
  await log(tx.id, "RESPONSE", { reverse: res });
  if (!res.ok) throw new CashError(res.message ?? "El proveedor no permitió la reversa.", "CONFLICT");
  await prisma.$transaction(async (db) => {
    await db.posTransaction.update({ where: { id: tx.id }, data: { status: "REVERSED" } });
    const payment = await db.salePayment.findUnique({ where: { posTransactionId: tx.id } });
    if (payment && payment.status === "APPROVED") {
      await db.salePayment.update({ where: { id: payment.id }, data: { status: "VOIDED" } });
      const sale = await db.sale.findUniqueOrThrow({ where: { id: tx.saleId } });
      const paidTotal = Math.max(0, sale.paidTotal - payment.amount);
      await db.sale.update({ where: { id: sale.id }, data: { paidTotal, balance: sale.total - sale.agreementAmount - paidTotal, status: paidTotal === 0 ? "OPEN" : "PARTIAL" } });
    }
  });
  await AuditService.log("pos.charge.reverse", s.userId, `tx=${tx.id} sale=${tx.saleId} amount=${tx.amount}`);
  await publish(s.clinicId, "cash", tx.saleId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Terminales
// ---------------------------------------------------------------------------

export async function listTerminals(s: CashSession) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  const [terminals, mine] = await Promise.all([
    prisma.posTerminal.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { createdAt: "asc" }, include: { register: { select: { name: true } } } }),
    prisma.posUserDefault.findUnique({ where: { userId_clinicId: { userId: s.userId, clinicId: s.clinicId } } }),
  ]);
  return {
    mode: await posMode(s.clinicId),
    defaultTerminalId: mine?.terminalId ?? null,
    items: terminals.map((t) => ({ id: t.id, name: t.name, providerTerminalId: t.providerTerminalId, registerId: t.registerId, registerName: t.register?.name ?? null, lastStatus: t.lastStatus, lastSeenAt: t.lastSeenAt?.toISOString() ?? null })),
  };
}

export async function saveTerminal(s: CashSession, input: { id?: string | null; name: string; providerTerminalId: string; registerId?: string | null; active?: boolean }) {
  if (s.role !== "ADMIN" && s.isSuperAdmin !== true) throw new Error("Acceso denegado.");
  const name = input.name?.trim().slice(0, 60);
  const pid = input.providerTerminalId?.trim().slice(0, 80);
  if (!name || !pid) throw new CashError("Escribe el nombre y el ID o serial del terminal.");
  if (input.registerId) {
    const r = await prisma.cashRegister.findFirst({ where: { id: input.registerId, clinicId: s.clinicId } });
    if (!r) throw new CashError("Caja no encontrada.", "NOT_FOUND");
  }
  try {
    const data = { name, providerTerminalId: pid, registerId: input.registerId ?? null, active: input.active ?? true };
    const t = input.id
      ? await prisma.posTerminal.update({ where: { id: (await prisma.posTerminal.findFirstOrThrow({ where: { id: input.id, clinicId: s.clinicId } })).id }, data })
      : await prisma.posTerminal.create({ data: { ...data, clinicId: s.clinicId } });
    await AuditService.log("pos.terminal.save", s.userId, `terminal=${t.id}`);
    return { id: t.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CashError("Ya hay un terminal con ese ID en esta sede.", "CONFLICT");
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new CashError("Terminal no encontrado.", "NOT_FOUND");
    throw error;
  }
}

export async function testTerminal(s: CashSession, id: string) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  const t = await prisma.posTerminal.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!t) throw new CashError("Terminal no encontrado.", "NOT_FOUND");
  const status = await (await posProvider(s.clinicId)).terminalStatus(t.providerTerminalId).catch(() => "UNKNOWN" as const);
  await prisma.posTerminal.update({ where: { id: t.id }, data: { lastStatus: status, lastSeenAt: status === "ONLINE" ? new Date() : t.lastSeenAt } });
  return { status };
}

export async function setDefaultTerminal(s: CashSession, terminalId: string | null) {
  if (!canUseCaja(s)) throw new Error("Acceso denegado.");
  if (!terminalId) {
    await prisma.posUserDefault.deleteMany({ where: { userId: s.userId, clinicId: s.clinicId } });
    return;
  }
  const t = await prisma.posTerminal.findFirst({ where: { id: terminalId, clinicId: s.clinicId, active: true } });
  if (!t) throw new CashError("Terminal no encontrado.", "NOT_FOUND");
  await prisma.posUserDefault.upsert({ where: { userId_clinicId: { userId: s.userId, clinicId: s.clinicId } }, create: { userId: s.userId, clinicId: s.clinicId, terminalId: t.id }, update: { terminalId: t.id } });
}

/** Firma del webhook: HMAC-SHA256 del cuerpo con POS_WEBHOOK_SECRET, en hexadecimal. */
export function validWebhookSignature(body: string, signature: string | null) {
  const secret = process.env.POS_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}
