import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { aiConnected } from "@/server/ai";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

/** IA en la ficha clinica: apagada por defecto. La activa un administrador de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { clinicalAiEnabled: true } });
    return NextResponse.json({ ok: true, enabled: s?.clinicalAiEnabled === true, ready: aiConnected() });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "No se pudo cargar." }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const parsed = z.object({ enabled: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos invalidos." }, { status: 400 });

    const row = await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      update: { clinicalAiEnabled: parsed.data.enabled },
      create: { clinicId: session.clinicId, clinicalAiEnabled: parsed.data.enabled },
      select: { clinicalAiEnabled: true },
    });
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "settings_changed", summary: `${parsed.data.enabled ? "Activó" : "Desactivó"} la IA en la ficha clínica`, detail: "IA_FICHA_CONFIG" }, req);
    return NextResponse.json({ ok: true, enabled: row.clinicalAiEnabled });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "No se pudo guardar." }, { status: 400 });
  }
}
