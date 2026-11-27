import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

/**
 * Estado corto de cada ajuste para la página de Configuración: cuántos boxes, servicios y personas
 * hay, qué está encendido y qué espera una decisión. Solo conteos y banderas: una consulta liviana
 * por dato, todas en paralelo. Quien no es administrador recibe un resumen vacío.
 */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (session.role !== "ADMIN" && !session.isSuperAdmin) {
      return NextResponse.json({ ok: true, summary: null });
    }
    const clinicId = session.clinicId;

    const [boxes, treatments, team, vacationsPending, settings, clinic] = await Promise.all([
      prisma.box.count({ where: { clinicId, isActive: true } }),
      prisma.treatment.count({ where: { clinicId } }),
      prisma.clinicMembership.count({ where: { clinicId, status: "ACTIVE" } }),
      prisma.vacationRequest.count({ where: { clinicId, status: "PENDING" } }),
      prisma.clinicSettings.findUnique({
        where: { clinicId },
        select: {
          bookingEnabled: true,
          overbookingEnabled: true,
          overbookingMaxPerDay: true,
          portalEnabled: true,
          sharedSessionsEnabled: true,
          clinicalAiEnabled: true,
          massMessagingEnabled: true,
          brandColor: true,
          logoBase64: true,
        },
      }),
      prisma.clinic.findUnique({ where: { id: clinicId }, select: { logo: true } }),
    ]);

    return NextResponse.json({
      ok: true,
      summary: {
        boxes,
        treatments,
        team,
        vacationsPending,
        bookingEnabled: settings?.bookingEnabled ?? false,
        overbookingEnabled: settings?.overbookingEnabled ?? true,
        overbookingMaxPerDay: settings?.overbookingMaxPerDay ?? 2,
        portalEnabled: settings?.portalEnabled ?? false,
        sharedSessionsEnabled: settings?.sharedSessionsEnabled ?? false,
        clinicalAiEnabled: settings?.clinicalAiEnabled ?? false,
        massMessagingEnabled: settings?.massMessagingEnabled ?? false,
        brandColor: settings?.brandColor ?? null,
        hasLogo: Boolean(clinic?.logo || settings?.logoBase64),
      },
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar el resumen de configuración.");
  }
}
