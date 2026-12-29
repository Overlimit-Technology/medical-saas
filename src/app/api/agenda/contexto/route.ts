import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { canSeeClinical, canUseCaja } from "@/lib/navigation";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { VacationsService } from "@/server/vacations/VacationsService";
import { HolidayService } from "@/server/holidays/HolidayService";
import { areaOf } from "@/lib/booking/areas";
import { weekOf } from "@/lib/clinic/hours";
import { readOwnHours } from "@/lib/clinic/ownHours";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { MaintenanceService } from "@/server/resources/MaintenanceService";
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

    // Sesión 9 (B-11): vacaciones aprobadas de los profesionales (60 días atrás a 180 adelante).
    const today = chileDateString(new Date());
    const [clinic, boxes, doctors, schedules, treatments, vacations, closed, resources, maintenance] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { openingTime: true, closingTime: true, weeklyHours: true, name: true, settings: { select: { bookingSlotMinutes: true } } } }),
      prisma.box.findMany({ where: { clinicId: session.clinicId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      isDoctor ? DoctorsService.listForUser(session.clinicId, session.userId) : DoctorsService.list(session.clinicId),
      prisma.clinicMembership.findMany({ where: { clinicId: session.clinicId, status: "ACTIVE", user: { role: "DOCTOR" } }, select: { userId: true, weeklyHours: true, visitMinutes: true, videoLink: true } }),
      prisma.treatment.findMany({ where: { clinicId: session.clinicId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, price: true, area: true } }),
      VacationsService.approvedInRange(session.clinicId, addDaysToDateString(today, -60), addDaysToDateString(today, 180)),
      // PA01: feriados y cierres de la sede en el mismo rango.
      HolidayService.closedDays(session.clinicId, addDaysToDateString(today, -60), addDaysToDateString(today, 180)),
      // PA11: salas, equipos y boxes en mantención (solo nombres y estado).
      prisma.resource.findMany({ where: { clinicId: session.clinicId, isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }], select: { id: true, name: true, kind: true, status: true, boxId: true } }),
      MaintenanceService.schedule(session.clinicId, today),
    ]);

    const doctorList = (Array.isArray(doctors) ? doctors : doctors ? [doctors] : []).map((d) => ({
      id: d.id,
      name: d.profile ? `${d.profile.firstName} ${d.profile.lastName}`.trim() : d.email,
      profession: d.doctorProfile?.profession?.name ?? d.doctorProfile?.specialty ?? null,
      area: areaOf(d.doctorProfile),
      hours: readOwnHours(schedules.find((s) => s.userId === d.id)?.weeklyHours),
      minutes: schedules.find((s) => s.userId === d.id)?.visitMinutes ?? null,
      // Para agendar por videollamada con su enlace de siempre.
      videoLink: schedules.find((s) => s.userId === d.id)?.videoLink ?? null,
    }));

    const canEdit = !isDoctor && hasPermission(session.role, session.permissions, "AGENDA", sa);
    // PA01: citas vigentes que quedaron en un feriado o cierre (para moverlas).
    const closedConflicts = canEdit ? await HolidayService.upcomingConflicts(session.clinicId, today) : [];

    return NextResponse.json({
      ok: true,
      data: {
        clinicName: clinic?.name ?? "",
        openingTime: clinic?.openingTime ?? "08:00",
        closingTime: clinic?.closingTime ?? "20:00",
        week: weekOf(clinic),
        // Cuánto dura una cita si el profesional no tiene lo suyo, y a qué puede venir la persona.
        visitMinutes: clinic?.settings?.bookingSlotMinutes ?? 30,
        treatments: treatments.map((t) => ({ ...t, price: Number(t.price) })),
        boxes: boxes.map((b) => ({ ...b, maintenance: resources.some((r) => r.boxId === b.id && r.status === "MAINTENANCE") })),
        // Mantención vencida: se avisa al elegir el equipo, sin impedirlo.
        resources: resources.filter((r) => r.kind !== "BOX").map(({ boxId: _b, ...r }) => (void _b, { ...r, overdue: maintenance.some((m) => m.id === r.id && m.state === "overdue") })),
        doctors: doctorList.sort((a, b) => a.name.localeCompare(b.name, "es")),
        me: { id: session.userId, role: session.role },
        vacations: vacations.filter((v) => doctorList.some((d) => d.id === v.userId)),
        closedDays: Array.from(closed.values()),
        closedConflicts,
        can: {
          edit: canEdit,
          caja: canUseCaja(session),
          patients: hasPermission(session.role, session.permissions, "PATIENTS", sa),
          clinical: canSeeClinical(session),
          attend: isDoctor && hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa),
        },
      },
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar la agenda.");
  }
}
