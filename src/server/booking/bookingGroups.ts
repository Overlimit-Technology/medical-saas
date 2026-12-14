import { prisma } from "@/lib/prisma";
import { isValidRun } from "@/lib/run";
import { formatChileDateTime, formatChileTime } from "@/lib/chileTime";
import { hasFeature } from "@/lib/plans/entitlements";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { BookingError, BookingService, MAX_DAYS_AHEAD, MIN_LEAD_MINUTES, type BookingPatientInput, type PublicClinic } from "@/server/booking/BookingService";
import { GroupSessionError, GroupSessionService } from "@/server/group-sessions/GroupSessionService";

/**
 * F-017 · Cupos de sesiones grupales en la reserva online. La sede marca cada sesión con «se puede reservar en
 * línea»; la página pública muestra las que tienen cupo (con la misma anticipación mínima y el mismo horizonte que
 * las horas sueltas) y el paciente toma un cupo con sus datos. La inscripción usa las reglas de siempre
 * (`GroupSessionService.addParticipant`): choques del paciente, cupo bajo candado y la cita propia de cada inscrito.
 */

/** ¿La sede ofrece sesiones grupales? (desde el plan que las incluye). */
export async function publicGroupsEnabled(clinicId: string) {
  return hasFeature(await getEntitlements(clinicId), "group_sessions");
}

export async function listPublicGroupSessions(clinicId: string, now?: Date) {
  if (!(await publicGroupsEnabled(clinicId))) return [];
  return GroupSessionService.publicList(clinicId, { leadMinutes: MIN_LEAD_MINUTES, days: MAX_DAYS_AHEAD, now });
}

export async function joinPublicGroupSession(input: { clinic: PublicClinic; sessionId: string; patient: BookingPatientInput; now?: Date }) {
  const { clinic } = input;
  if (!isValidRun(input.patient.run)) throw new BookingError("El RUN no es valido. Revisa el numero y el digito verificador.");
  // Solo sesiones que hoy se ofrecen en la página (marcadas, activas, con cupo y dentro del plazo).
  const offered = (await listPublicGroupSessions(clinic.clinicId, input.now)).find((s) => s.id === input.sessionId);
  if (!offered) throw new BookingError("Esa sesión ya no tiene cupos disponibles. Elige otra.");

  const patient = await BookingService.findOrCreatePatient(prisma, clinic.clinicId, input.patient);
  let appointmentId: string;
  try {
    appointmentId = (await GroupSessionService.addParticipant(clinic.clinicId, offered.id, patient.id, null, { online: true })).appointmentId;
  } catch (e) {
    if (e instanceof GroupSessionError) {
      if (/ya está inscrito/.test(e.message)) throw new BookingError("Ya tienes un cupo en esta sesión.");
      if (/llena/.test(e.message)) throw new BookingError("Esa sesión se acaba de llenar. Elige otra.");
      if (/paciente ya tiene otra cita/.test(e.message)) throw new BookingError("Ya tienes una reserva en ese horario.");
      throw new BookingError("No pudimos tomar el cupo. Elige otra sesión o llama a la clínica.");
    }
    throw e;
  }
  const startAt = new Date(offered.startAt);
  return {
    appointmentId,
    title: offered.title,
    doctorId: offered.doctorId,
    doctorName: offered.doctorName,
    when: formatChileDateTime(startAt),
    time: formatChileTime(startAt),
    clinicName: clinic.name,
  };
}
