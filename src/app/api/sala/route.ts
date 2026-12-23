import { prisma } from "@/lib/prisma";
import { laneOf } from "@/lib/sala-kine/salaKine";
import { authorizersOf, kinesOf, todayRange } from "@/server/sala/SalaAccess";
import { readSala } from "@/server/sala/salaSession";
import { ok, salaFail, salaSession } from "@/server/sala/salaHttp";

export const dynamic = "force-dynamic";

/** Pacientes de hoy como personas bloqueadas: nombre, hora, profesional y estado. Nada clínico. */
export async function GET() {
  try {
    const session = await salaSession();
    const [kines, authorizers, claims] = await Promise.all([kinesOf(session.clinicId), authorizersOf(session.clinicId), readSala(session)]);
    const rows = await prisma.appointment.findMany({
      where: { clinicId: session.clinicId, startAt: todayRange(), status: { not: "CANCELLED" }, doctorId: { in: kines.map((k) => k.id) } },
      orderBy: { startAt: "asc" },
      select: { id: true, startAt: true, endAt: true, status: true, arrivedAt: true, doctorId: true, patient: { select: { firstName: true, lastName: true } }, clinicalVisits: { select: { id: true }, take: 1 } },
    });
    return ok({
      people: rows.map((a) => ({
        appointmentId: a.id,
        name: `${a.patient.firstName} ${a.patient.lastName}`.trim(),
        startAt: a.startAt.toISOString(),
        doctorId: a.doctorId,
        doctor: kines.find((k) => k.id === a.doctorId)?.name ?? "Profesional",
        lane: laneOf({ status: a.status, arrivedAt: a.arrivedAt?.toISOString() ?? null }),
        noShow: a.status === "NO_SHOW",
        // Empezada y sin cerrar: se ve de inmediato qué falta terminar.
        started: a.clinicalVisits.length > 0 && a.status !== "COMPLETED",
      })),
      kines: kines.map(({ id, name }) => ({ id, name })),
      authorizers,
      active: claims ? { appointmentId: claims.a, professionalId: claims.u } : null,
    });
  } catch (error) {
    return salaFail(error, "No se pudo abrir la sala.");
  }
}
