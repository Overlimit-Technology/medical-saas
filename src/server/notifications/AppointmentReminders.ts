import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileStartOfDay, formatChile } from "@/lib/chileTime";
import { sendEmail, type SendEmailResult } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import { safeErrorMessage, type JobOutcome } from "@/server/cron/JobRunner";

/**
 * Recordatorio de cita por correo (Fase 0.2; PA02 lo amplía con WhatsApp y respuestas).
 *
 * Ventana: todas las citas de **mañana en hora de Chile** (de 00:00 a 24:00 locales), sin importar a qué hora
 * corra el cron. Antes era "entre 23 y 25 horas desde ahora", y con un cron diario solo alcanzaba a las citas
 * de dos horas del día (D-189). Cada cita se marca con `reminderSentAt` antes de enviar, así que correr el cron
 * dos veces (o cada hora) nunca repite el correo.
 */
export function reminderRange(now: Date): { day: string; from: Date; to: Date } {
  const day = addDaysToDateString(chileDateString(now), 1);
  return {
    day,
    from: chileStartOfDay(day),
    to: chileStartOfDay(addDaysToDateString(day, 1)),
  };
}

type Sender = (input: { origin: string; to: string; subject: string; html?: string }) => Promise<SendEmailResult>;

export async function sendAppointmentReminders(options: {
  now?: Date;
  origin: string;
  send?: Sender;
  /** Solo para pruebas: limita a una sede y a ciertas citas. */
  clinicId?: string;
  appointmentIds?: string[];
}): Promise<JobOutcome> {
  const now = options.now ?? new Date();
  const send = options.send ?? sendEmail;
  const range = reminderRange(now);

  const appointments = await prisma.appointment.findMany({
    where: {
      ...(options.clinicId ? { clinicId: options.clinicId } : {}),
      ...(options.appointmentIds ? { id: { in: options.appointmentIds } } : {}),
      startAt: { gte: range.from, lt: range.to },
      status: { notIn: ["CANCELLED", "NO_SHOW"] },
      reminderSentAt: null,
      patient: { email: { not: null } },
      clinic: { isActive: true },
    },
    select: {
      id: true,
      clinicId: true,
      startAt: true,
      patient: { select: { email: true, firstName: true, lastName: true, secondLastName: true } },
      doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
      clinic: { select: { name: true } },
    },
    orderBy: { startAt: "asc" },
  });

  let processed = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const appt of appointments) {
    const to = appt.patient.email?.trim();
    if (!to) {
      skipped++;
      continue;
    }

    const tpl = await resolveEmailTemplate(appt.clinicId, "APPOINTMENT_REMINDER", {
      patientName: [appt.patient.firstName, appt.patient.lastName, appt.patient.secondLastName ?? ""].join(" ").trim(),
      doctorName:
        [appt.doctor.profile?.firstName ?? "", appt.doctor.profile?.lastName ?? ""].join(" ").trim() || appt.doctor.email,
      dateTime: formatChile(appt.startAt, "full"),
      clinicName: appt.clinic.name || "Tu clínica",
    });
    // La sede apagó este correo: no se marca, por si lo vuelve a encender antes de la cita.
    if (!tpl.enabled) {
      skipped++;
      continue;
    }

    // Se reserva la cita antes de enviar: si otra corrida llegó primero, no se repite.
    const claim = await prisma.appointment.updateMany({
      where: { id: appt.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    });
    if (claim.count === 0) {
      skipped++;
      continue;
    }

    try {
      const result = await send({ origin: options.origin, to, subject: tpl.subject, html: tpl.body });
      if (!result.ok) throw new Error(result.error);
      processed++;
    } catch (err) {
      failed++;
      // Se libera para que la próxima corrida lo reintente.
      await prisma.appointment.updateMany({ where: { id: appt.id, reminderSentAt: now }, data: { reminderSentAt: null } });
      if (errors.length < 5) errors.push(safeErrorMessage(err));
    }
  }

  return {
    processed,
    failed,
    detail: { day: range.day, total: appointments.length, skipped, errors },
  };
}
