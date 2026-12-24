import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { WEEK_ORDER, dayRange, weekOf } from "@/lib/clinic/hours";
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

    const [boxes, treatments, team, vacationsPending, settings, clinic, pricedTreatments, professionals, whatsapp, appointment, agreements] = await Promise.all([
      prisma.box.count({ where: { clinicId, isActive: true } }),
      prisma.treatment.count({ where: { clinicId, isActive: true } }),
      prisma.clinicMembership.count({ where: { clinicId, status: "ACTIVE" } }),
      prisma.vacationRequest.count({ where: { clinicId, status: "PENDING" } }),
      prisma.clinicSettings.findUnique({
        where: { clinicId },
        select: {
          bookingEnabled: true,
          incidentsEnabled: true,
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
      prisma.clinic.findUnique({ where: { id: clinicId }, select: { logo: true, address: true, phone: true, planName: true, openingTime: true, closingTime: true, weeklyHours: true } }),
      // Guía «Deja lista tu clínica».
      prisma.treatment.count({ where: { clinicId, isActive: true, price: { gt: 0 } } }),
      prisma.clinicMembership.count({ where: { clinicId, status: "ACTIVE", user: { role: "DOCTOR" } } }),
      prisma.metaConnection.count({ where: { clinicId, channel: "WHATSAPP", status: "CONNECTED" } }),
      prisma.appointment.findFirst({ where: { clinicId }, select: { id: true } }),
      prisma.agreement.count({ where: { clinicId, active: true } }),
    ]);
    const week = weekOf(clinic);
    const hasLogo = Boolean(clinic?.logo || settings?.logoBase64);

    return NextResponse.json({
      ok: true,
      summary: {
        clinicId,
        boxes,
        treatments,
        team,
        agreements,
        openDays: dayRange(WEEK_ORDER.filter((d) => week[d])),
        planName: clinic?.planName ?? null,
        vacationsPending,
        bookingEnabled: settings?.bookingEnabled ?? false,
        incidentsEnabled: settings?.incidentsEnabled ?? false,
        overbookingEnabled: settings?.overbookingEnabled ?? true,
        overbookingMaxPerDay: settings?.overbookingMaxPerDay ?? 2,
        portalEnabled: settings?.portalEnabled ?? false,
        sharedSessionsEnabled: settings?.sharedSessionsEnabled ?? false,
        clinicalAiEnabled: settings?.clinicalAiEnabled ?? false,
        massMessagingEnabled: settings?.massMessagingEnabled ?? false,
        brandColor: settings?.brandColor ?? null,
        hasLogo,
        setup: {
          hasLogo,
          hasContact: Boolean(clinic?.address && clinic?.phone),
          boxes,
          pricedTreatments,
          professionals,
          bookingEnabled: settings?.bookingEnabled ?? false,
          whatsappConnected: whatsapp > 0,
          hasAppointments: Boolean(appointment),
        },
      },
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar el resumen de configuración.");
  }
}
