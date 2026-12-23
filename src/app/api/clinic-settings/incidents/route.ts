import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { incidentsEnabled } from "@/server/quality/AdverseEventsService";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, enabled: await incidentsEnabled(session.clinicId) });
  } catch (error) {
    return apiError(error, "No se pudo cargar el ajuste.");
  }
}

/** PATCH · solo administración. Apagarlo lo saca del menú y no borra nada. */
export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const parsed = z.object({ enabled: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const { enabled } = parsed.data;
    if (enabled) await requireFeature(session.clinicId, "adverse_events");
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, incidentsEnabled: enabled },
      update: { incidentsEnabled: enabled },
    });
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "settings_changed", summary: `${enabled ? "Encendió" : "Apagó"} el registro de incidentes` }, req);
    return NextResponse.json({ ok: true, enabled });
  } catch (error) {
    return apiError(error, "No se pudo guardar.");
  }
}
