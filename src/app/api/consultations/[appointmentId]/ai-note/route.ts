import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";

// POST /api/consultations/:appointmentId/ai-note -> propone la nota a partir del dictado.
// Punto de conexion para el proveedor de IA: hoy solo valida que la sede la tenga activada.
export async function POST() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);

    const settings = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { clinicalAiEnabled: true } });
    if (!settings?.clinicalAiEnabled) {
      return NextResponse.json({ ok: false, error: "La IA no esta activada en esta sede." }, { status: 403 });
    }
    return NextResponse.json({ ok: false, error: "La IA todavia no esta conectada. El dictado quedo guardado en la ficha." }, { status: 501 });
  } catch (error) {
    return clinicalError(error, "No se pudo generar la nota.");
  }
}
