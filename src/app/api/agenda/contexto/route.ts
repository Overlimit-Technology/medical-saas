import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/**
 * GET /api/agenda/contexto -> lo que la Agenda necesita para dibujarse: horario de la sede,
 * profesionales y boxes activos (solo nombres) y qué puede hacer la persona.
 */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA", "CLINICAL_VISITS"]);
    const sa = session.isSuperAdmin === true;
    const isDoctor = session.role === "DOCTOR";

    const [clinic, boxes, doctors] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { openingTime: true, closingTime: true, name: true } }),
      prisma.box.findMany({ where: { clinicId: session.clinicId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      isDoctor ? DoctorsService.listForUser(session.clinicId, session.userId) : DoctorsService.list(session.clinicId),
    ]);

    const doctorList = (Array.isArray(doctors) ? doctors : doctors ? [doctors] : []).map((d) => ({
      id: d.id,
      name: d.profile ? `${d.profile.firstName} ${d.profile.lastName}`.trim() : d.email,
      profession: d.doctorProfile?.profession?.name ?? null,
    }));

    return NextResponse.json({
      ok: true,
      data: {
        clinicName: clinic?.name ?? "",
        openingTime: clinic?.openingTime ?? "08:00",
        closingTime: clinic?.closingTime ?? "20:00",
        boxes,
        doctors: doctorList.sort((a, b) => a.name.localeCompare(b.name, "es")),
        me: { id: session.userId, role: session.role },
        can: {
          edit: !isDoctor && hasPermission(session.role, session.permissions, "AGENDA", sa),
          caja: canUseCaja(session),
          patients: hasPermission(session.role, session.permissions, "PATIENTS", sa),
          clinical: hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa),
          attend: isDoctor && hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa),
        },
      },
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar la agenda.");
  }
}
