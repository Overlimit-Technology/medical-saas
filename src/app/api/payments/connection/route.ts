import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { disconnectPaymentConnection, mercadoPagoAppConfig, saveSimpleConnection, simulatedAllowed, toPublicPaymentConnection } from "@/server/payments/connections";
import { klapMode } from "@/server/payments/providers/klap";
import { PROVIDER_LABEL, type ProviderKey } from "@/lib/payments/rules";
import { holdMinutes } from "@/lib/payments/deposit";

export const dynamic = "force-dynamic";

async function audit(session: { clinicId: string; userId: string }, action: string, summary: string, req: Request) {
  await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action, summary, entityType: "payment_connection" }, req);
}

/** 3.1 · Conexiones de pago de la sede (sin tokens). Solo ADMIN: todo lo que mueve dinero es de administración. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const [rows, clinic] = await Promise.all([
      prisma.paymentConnection.findMany({ where: { clinicId: session.clinicId }, orderBy: { createdAt: "asc" } }),
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { depositHoldMinutes: true } }),
    ]);
    return NextResponse.json({
      ok: true,
      connections: rows.map(toPublicPaymentConnection),
      available: { mercadopago: Boolean(mercadoPagoAppConfig()), klap: klapMode() === "simulado", simulado: simulatedAllowed() },
      depositHoldMinutes: holdMinutes(clinic?.depositHoldMinutes),
    });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los pagos en línea.");
  }
}

/** Conecta Klap (solo en modo simulado mientras no haya convenio) o el modo de prueba. Mercado Pago va por OAuth. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = z.object({ provider: z.enum(["klap", "simulado"]) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Proveedor no válido." }, { status: 400 });
    const provider = parsed.data.provider;
    if (provider === "simulado" && !simulatedAllowed()) return NextResponse.json({ ok: false, error: "El modo de prueba no está disponible aquí." }, { status: 403 });
    if (provider === "klap" && klapMode() !== "simulado") return NextResponse.json({ ok: false, error: "Klap todavía no está habilitado." }, { status: 501 });
    const row = await saveSimpleConnection(session.clinicId, session.userId, provider);
    await audit(session, "payments_connect", `Conectó ${PROVIDER_LABEL[provider]}`, req);
    return NextResponse.json({ ok: true, connection: toPublicPaymentConnection(row) });
  } catch (error) {
    return apiError(error, "No se pudo conectar.");
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const provider = new URL(req.url).searchParams.get("provider") ?? "";
    if (!(provider in PROVIDER_LABEL)) return NextResponse.json({ ok: false, error: "Proveedor no válido." }, { status: 400 });
    await disconnectPaymentConnection(session.clinicId, provider);
    await audit(session, "payments_disconnect", `Desconectó ${PROVIDER_LABEL[provider as ProviderKey]}`, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo desconectar.");
  }
}

/** 3.2 · Minutos para pagar el abono antes de liberar la hora. */
export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = z.object({ depositHoldMinutes: z.number().int().min(10).max(1440) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe entre 10 y 1440 minutos." }, { status: 400 });
    await prisma.clinic.update({ where: { id: session.clinicId }, data: { depositHoldMinutes: parsed.data.depositHoldMinutes } });
    await audit(session, "payments_settings", `Plazo para pagar el abono: ${parsed.data.depositHoldMinutes} min`, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo guardar.");
  }
}
