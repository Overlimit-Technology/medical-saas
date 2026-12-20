import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { WhatsAppQuota } from "@/server/messaging/whatsappQuota";
import { overageChargeClp, usageLabel } from "@/lib/messaging/whatsappQuota";

export const dynamic = "force-dynamic";

/** 2.4 · Uso de WhatsApp del mes de la sede («187 de 300 mensajes este mes»). Lo ve todo el equipo (la bandeja avisa). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const quota = await WhatsAppQuota.status(session.clinicId);
    return NextResponse.json({ ok: true, ...quota, label: usageLabel(quota.sent, quota.included), overageChargeClp: overageChargeClp(quota.overage), canEdit: session.role === "ADMIN" });
  } catch (error) {
    return apiError(error, "No se pudo cargar el uso de WhatsApp.");
  }
}

const bodySchema = z.object({ overageEnabled: z.boolean() });

/** Activa o desactiva el cobro por mensaje extra. Solo ADMIN: mueve dinero. */
export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const { overageEnabled } = parsed.data;
    await prisma.clinicSettings.upsert({ where: { clinicId: session.clinicId }, create: { clinicId: session.clinicId, whatsappOverageEnabled: overageEnabled }, update: { whatsappOverageEnabled: overageEnabled } });
    await AuditService.record(
      {
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "configuracion",
        action: "whatsapp_overage_updated",
        entityType: "clinic_settings",
        entityId: session.clinicId,
        summary: overageEnabled ? "Activó el cobro por mensaje extra de WhatsApp" : "Desactivó el cobro por mensaje extra de WhatsApp",
      },
      req,
    );
    const quota = await WhatsAppQuota.status(session.clinicId);
    return NextResponse.json({ ok: true, ...quota, label: usageLabel(quota.sent, quota.included), overageChargeClp: overageChargeClp(quota.overage), canEdit: true });
  } catch (error) {
    return apiError(error, "No se pudo guardar la opción.");
  }
}
