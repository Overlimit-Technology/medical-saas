import { prisma } from "@/lib/prisma";
import { professionalName } from "@/lib/people/professionalName";
import { hasPermission } from "@/lib/permissions";
import type { ShellSession } from "@/server/shell/ShellService";

/**
 * Buscador global (Ctrl/⌘ + K). Solo la sede activa y solo lo que la persona puede ver:
 * - Pacientes: con PATIENTS, todos los de la sede; un Profesional sin PATIENTS, solo los que atiende.
 * - Citas: con AGENDA (el Profesional, solo las suyas).
 * - Interesados: con LEADS.
 * Devuelve nombres, RUT y horas; nunca contenido clínico.
 */

const LIMIT = 6;

const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

export async function globalSearch(session: ShellSession, rawQuery: string) {
  const q = fold(rawQuery);
  if (q.length < 2) return { patients: [], appointments: [], leads: [] };

  const sa = session.isSuperAdmin === true;
  const isDoctor = session.role === "DOCTOR";
  const canPatients = hasPermission(session.role, session.permissions, "PATIENTS", sa);
  const canAgenda = hasPermission(session.role, session.permissions, "AGENDA", sa);
  const canLeads = hasPermission(session.role, session.permissions, "LEADS", sa);

  const runDigits = q.replace(/[^0-9kK]/g, "").toUpperCase();
  const words = q.split(/\s+/).filter(Boolean).slice(0, 3);
  const nameFilter = words.map((w) => ({
    OR: [
      { firstName: { contains: w, mode: "insensitive" as const } },
      { lastName: { contains: w, mode: "insensitive" as const } },
      { secondLastName: { contains: w, mode: "insensitive" as const } },
    ],
  }));
  const patientWhere = {
    clinicId: session.clinicId,
    isActive: true,
    OR: [
      { AND: nameFilter },
      ...(runDigits.length >= 4 ? [{ runNormalized: { contains: runDigits } }] : []),
    ],
  };

  const doctorOnlyPatients = isDoctor && !canPatients;
  const searchPatients = canPatients || isDoctor;

  const [patients, appointments, leads] = await Promise.all([
    searchPatients
      ? prisma.patient.findMany({
          where: doctorOnlyPatients ? { ...patientWhere, appointments: { some: { doctorId: session.userId } } } : patientWhere,
          take: LIMIT,
          orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
          select: {
            id: true,
            firstName: true,
            lastName: true,
            run: true,
            appointments: doctorOnlyPatients
              ? { where: { doctorId: session.userId }, orderBy: { startAt: "desc" }, take: 1, select: { id: true } }
              : false,
          },
        })
      : Promise.resolve([]),
    canAgenda
      ? prisma.appointment.findMany({
          where: {
            clinicId: session.clinicId,
            ...(isDoctor ? { doctorId: session.userId } : {}),
            status: { not: "CANCELLED" },
            startAt: { gte: new Date(Date.now() - 7 * 86400000), lt: new Date(Date.now() + 60 * 86400000) },
            patient: { AND: nameFilter },
          },
          take: LIMIT,
          orderBy: { startAt: "asc" },
          select: {
            id: true,
            startAt: true,
            patient: { select: { firstName: true, lastName: true } },
            doctor: { select: { email: true, name: true, profile: { select: { firstName: true, lastName: true } } } },
          },
        })
      : Promise.resolve([]),
    canLeads
      ? prisma.crmLead.findMany({
          where: {
            clinicId: session.clinicId,
            archived: false,
            OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }],
          },
          take: LIMIT,
          orderBy: { updatedAt: "desc" },
          select: { id: true, name: true, channel: true },
        })
      : Promise.resolve([]),
  ]);

  return {
    patients: patients.map((p) => {
      const last = "appointments" in p && Array.isArray(p.appointments) ? p.appointments[0] : undefined;
      return {
        id: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        run: p.run,
        // Con PATIENTS se abre la ficha; el Profesional que atiende abre la ficha en su historia clínica (QA sesión 10).
        href: canPatients ? `/pacientes/${p.id}` : isDoctor && hasPermission(session.role, session.permissions, "CLINICAL_VISITS", sa) ? `/pacientes/${p.id}?tab=clinica` : last ? `/atenciones/${last.id}` : null,
      };
    }),
    appointments: appointments.map((a) => ({
      id: a.id,
      startAt: a.startAt.toISOString(),
      patientName: `${a.patient.firstName} ${a.patient.lastName}`.trim(),
      doctorName: professionalName(a.doctor, ""),
      // Solo quien tiene Agenda recibe citas en la búsqueda: se abren en el panel de la Agenda (1.5).
      href: `/agenda?cita=${a.id}`,
    })),
    leads: leads.map((l) => ({ id: l.id, name: l.name, channel: l.channel, href: `/crm/interesados?lead=${encodeURIComponent(l.id)}` })),
  };
}
