import { prisma } from "@/lib/prisma";
import { formatChile } from "@/lib/chileTime";
import { parseReminderButton, reminderReplyText, samePhone } from "@/lib/messaging/reminderButtons";
import { SelfService, SelfServiceError } from "@/server/appointments/SelfService";

/**
 * 2.2 · El paciente apretó «Confirmar» o «Cancelar» en el recordatorio de WhatsApp.
 * Actúa sobre sus citas ya recordadas (reminderSentAt) que aún no empiezan, con las mismas reglas que el enlace
 * (SelfService: plazos de cancelación, auditoría, aviso a recepción). Devuelve el texto para responderle,
 * o null si el botón no es de un recordatorio.
 */
export async function handleReminderButton(input: { clinicId: string; fromPhone: string | null; payload: string | null; now?: Date }): Promise<string | null> {
  const parsed = parseReminderButton(input.payload);
  if (!parsed) return null;
  const now = input.now ?? new Date();
  const patient = await prisma.patient.findFirst({ where: { id: parsed.patientId, clinicId: input.clinicId }, select: { id: true, phone: true } });
  // El teléfono que respondió tiene que ser el del paciente: nadie confirma ni cancela por otro.
  if (!patient || !samePhone(patient.phone, input.fromPhone)) {
    return "No pudimos asociar tu respuesta a una cita. Escríbenos y te ayudamos.";
  }
  const appointments = await prisma.appointment.findMany({
    where: { clinicId: input.clinicId, patientId: patient.id, reminderSentAt: { not: null }, startAt: { gt: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    orderBy: { startAt: "asc" },
    select: { id: true, startAt: true },
    take: 10,
  });
  const scope = { clinicId: input.clinicId, patientId: patient.id };
  let done = 0;
  let problem: string | null = null;
  const times: string[] = [];
  for (const appt of appointments) {
    try {
      if (parsed.action === "confirm") await SelfService.confirm(scope, appt.id, "whatsapp", {}, now);
      else await SelfService.cancel(scope, appt.id, "whatsapp", {}, now);
      done += 1;
      times.push(`${formatChile(appt.startAt, "full")}`);
    } catch (error) {
      if (error instanceof SelfServiceError) problem = error.message;
      else throw error;
    }
  }
  return reminderReplyText(parsed.action, { done, times, problem });
}
