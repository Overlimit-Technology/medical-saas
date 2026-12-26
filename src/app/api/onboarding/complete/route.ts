import { NextResponse } from "next/server";
import { homePathFor } from "@/lib/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { readMgSession } from "@/server/auth/mgSession";
import { readMgClinic } from "@/server/clinics/mgClinic";
import { prisma } from "@/lib/prisma";
import { BOOKING_KEYS, MODULE_KEYS, PAIN_KEYS, SPECIALTY_KEYS, TEAM_KEYS, clinicTypeOf } from "@/presentation/onboarding/data";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const AnswersSchema = z.object({
  specialties: z.array(z.enum(SPECIALTY_KEYS)).min(1).max(SPECIALTY_KEYS.length),
  teamSize: z.enum(TEAM_KEYS),
  patientsPerWeek: z.number().int().min(1).max(1000),
  pains: z.array(z.enum(PAIN_KEYS)).max(PAIN_KEYS.length),
  bookingMethod: z.enum(BOOKING_KEYS),
  modules: z.array(z.enum(MODULE_KEYS)).min(1).max(MODULE_KEYS.length),
  notes: z.string().trim().max(500).optional(),
});

export async function POST(req: Request) {
  try {
    const sessionCookie = (await cookies()).get("mg_session")?.value;
    const session = await readMgSession(sessionCookie);
    if (!session) {
      return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
    }

    const clinicCookie = (await cookies()).get("mg_clinic")?.value;
    const clinic = await readMgClinic(clinicCookie);
    if (!clinic || clinic.userId !== session.userId) {
      return NextResponse.json({ ok: false, error: "Sesión de clínica inválida" }, { status: 401 });
    }

    const parsed = AnswersSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Respuestas inválidas" }, { status: 400 });
    }
    const specialties = Array.from(new Set(parsed.data.specialties));
    // clinicType: la especialidad si es una sola, "mixta" si son varias. La lista completa va en onboardingAnswers.
    const clinicType = clinicTypeOf(specialties);
    const rest = { ...parsed.data, specialties };

    await prisma.clinic.update({
      where: { id: clinic.clinicId },
      data: {
        clinicType,
        onboardingAnswers: { ...rest, modules: Array.from(new Set(rest.modules)), pains: Array.from(new Set(rest.pains)) },
        onboardingCompletedAt: new Date(),
      },
    });

    const roleHome = homePathFor(session.role, session.isSuperAdmin === true);

    return NextResponse.json({ ok: true, redirectTo: roleHome });
  } catch (e) {
    console.error("[POST /api/onboarding/complete]", e);
    await reportError(e, { source: "api", route: "/api/onboarding/complete", status: 500 });
    return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
  }
}
