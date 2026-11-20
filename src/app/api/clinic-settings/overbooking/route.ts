import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { getOverbookingConfig } from "@/server/appointments/AppointmentsService";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  maxPerDay: z.number().int().min(0).max(20).optional(),
});

// GET: cualquier miembro de la sede (la agenda lo usa para ofrecer o no el sobrecupo).
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await getOverbookingConfig(session.clinicId)) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo cargar la configuracion.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

// PATCH: solo administradores de la sede.
export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos invalidos." }, { status: 400 });
    }

    const data = {
      ...(parsed.data.enabled !== undefined ? { overbookingEnabled: parsed.data.enabled } : {}),
      ...(parsed.data.maxPerDay !== undefined ? { overbookingMaxPerDay: parsed.data.maxPerDay } : {}),
    };

    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, ...data },
      update: data,
    });

    const admin = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    await AuditService.log(
      "SOBRECUPOS_CONFIG",
      admin?.email ?? session.userId,
      `Sede ${session.clinicId}: ${JSON.stringify(parsed.data)}`
    );

    return NextResponse.json({ ok: true, ...(await getOverbookingConfig(session.clinicId)) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo guardar la configuracion.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
