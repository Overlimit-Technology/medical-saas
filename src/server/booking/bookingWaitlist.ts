import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { prisma } from "@/lib/prisma";
import { isValidRun } from "@/lib/run";
import { hasFeature } from "@/lib/plans/entitlements";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { BookingError, BookingService, type BookingPatientInput, type PublicClinic } from "@/server/booking/BookingService";
import { WaitlistError, WaitlistService, type TimePreference } from "@/server/waitlist/WaitlistService";

/** Hasta cuántos días hacia adelante puede empezar el rango y cuánto puede durar (F-016). */
export const PUBLIC_WAITLIST_MAX_START_DAYS = 60;
export const PUBLIC_WAITLIST_MAX_SPAN_DAYS = 30;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Revisa el rango pedido desde la reserva online. Devuelve el mensaje de error o null. */
export function checkWaitlistRange(fromDate: string, toDate: string, today: string): string | null {
  if (!DATE.test(fromDate) || !DATE.test(toDate)) return "Elige las fechas en que te acomoda.";
  if (fromDate < today) return "La fecha de inicio no puede ser anterior a hoy.";
  if (fromDate > addDaysToDateString(today, PUBLIC_WAITLIST_MAX_START_DAYS)) return `Solo puedes anotarte para los próximos ${PUBLIC_WAITLIST_MAX_START_DAYS} días.`;
  if (toDate < fromDate) return "La fecha final no puede ser anterior a la inicial.";
  if (toDate > addDaysToDateString(fromDate, PUBLIC_WAITLIST_MAX_SPAN_DAYS)) return `El rango puede ser de hasta ${PUBLIC_WAITLIST_MAX_SPAN_DAYS} días.`;
  return null;
}

/** ¿La sede ofrece «Avísame si se libera» en su reserva online? Depende del plan (lista de espera). */
export async function publicWaitlistEnabled(clinicId: string) {
  return hasFeature(await getEntitlements(clinicId), "waitlist");
}

/**
 * F-016 · «Avísame si se libera una hora» desde la reserva online: busca o crea al paciente por RUN
 * (igual que reservar) y lo inscribe en la lista de espera con origen «booking». Cuando se libere una
 * hora que calce, el ciclo de la lista de espera le envía la oferta por WhatsApp o correo.
 */
export async function joinPublicWaitlist(input: {
  clinic: PublicClinic;
  doctorId: string | null;
  /** Sin profesional elegido: qué atención espera. */
  area?: string | null;
  fromDate: string;
  toDate: string;
  timePreference: TimePreference;
  patient: BookingPatientInput;
  now?: Date;
}) {
  const { clinic } = input;
  if (!isValidRun(input.patient.run)) throw new BookingError("El RUN no es válido. Revisa el número y el dígito verificador.");
  if (!(await publicWaitlistEnabled(clinic.clinicId))) throw new BookingError("La lista de espera no está disponible en esta clínica.");
  const rangeError = checkWaitlistRange(input.fromDate, input.toDate, chileDateString(input.now ?? new Date()));
  if (rangeError) throw new BookingError(rangeError);

  let doctorName: string | null = null;
  let area: string | null = null;
  const doctors = await BookingService.listDoctors(clinic.clinicId);
  if (input.doctorId) {
    const doctor = doctors.find((d) => d.id === input.doctorId);
    if (!doctor) throw new BookingError("Ese profesional no está disponible para reservas online.");
    doctorName = doctor.name;
  } else {
    area = BookingService.areaFor(doctors, input.area);
  }

  const patient = await BookingService.findOrCreatePatient(prisma, clinic.clinicId, input.patient);

  try {
    await WaitlistService.add({
      clinicId: clinic.clinicId,
      patientId: patient.id,
      doctorId: input.doctorId,
      area,
      fromDate: input.fromDate,
      toDate: input.toDate,
      timePreference: input.timePreference,
      notes: "Se anotó al reservar por internet.",
      source: "booking",
      createdById: null,
    });
  } catch (error) {
    if (error instanceof WaitlistError && error.status === 409) {
      throw new BookingError("Ya estás en la lista de espera. Te avisaremos si se libera una hora.");
    }
    throw error;
  }
  return { doctorName, clinicName: clinic.name };
}
