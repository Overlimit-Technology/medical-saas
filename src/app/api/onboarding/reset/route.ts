import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { readMgSession } from "@/server/auth/mgSession";
import { readMgClinic } from "@/server/clinics/mgClinic";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

/**
 * Resetea el onboarding de la clínica activa.
 * Solo disponible para ADMIN. Útil durante el desarrollo y pruebas.
 * Uso: POST /api/onboarding/reset
 */
export async function POST() {
  try {
    const sessionCookie = (await cookies()).get("mg_session")?.value;
    const session = await readMgSession(sessionCookie);
    if (!session) {
      return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
    }
    if (session.role !== "ADMIN" && !session.isSuperAdmin) {
      return NextResponse.json({ ok: false, error: "Solo administradores" }, { status: 403 });
    }

    const clinicCookie = (await cookies()).get("mg_clinic")?.value;
    const clinic = await readMgClinic(clinicCookie);
    if (!clinic || clinic.userId !== session.userId) {
      return NextResponse.json({ ok: false, error: "Sesión de clínica inválida" }, { status: 401 });
    }

    await prisma.clinic.update({
      where: { id: clinic.clinicId },
      data: { clinicType: null, onboardingAnswers: Prisma.DbNull, onboardingCompletedAt: null },
    });

    return NextResponse.json({ ok: true, message: "Onboarding reseteado. Recarga la página." });
  } catch (e) {
    console.error("[POST /api/onboarding/reset]", e);
    await reportError(e, { source: "api", route: "/api/onboarding/reset", status: 500 });
    return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
  }
}
