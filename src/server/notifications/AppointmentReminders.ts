import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileStartOfDay, formatChile } from "@/lib/chileTime";
import { type SendEmailResult } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import { safeErrorMessage, type JobOutcome } from "@/server/cron/JobRunner";
import { MessagingService } from "@/server/messaging/MessagingService";
import { actionLinkUrl, createActionToken } from "@/server/appointments/actionLink";

/**
 * Recordatorio de cita (Fase 0.2; PA02 lo pasa al servicio de mensajería: WhatsApp o correo, con enlace para
 * confirmar, cancelar o pedir otra hora).
 *
 * Cuándo: `ClinicSettings.reminderHoursBefore`. Con 24 (por defecto) son todas las citas de **mañana en hora de
 * Chile**, sin importar a qué hora corra el cron (D-189). Con otro valor, las citas que empiezan dentro de esas
 * horas. Varias citas del mismo paciente el mismo día van en **un solo mensaje**. Cada cita se marca con
 * `reminderSentAt` antes de enviar, así que correr el cron dos veces nunca repite el aviso; si el envío falla se
 * libera para reintentar, y si no hay por dónde enviarlo (sin datos o sin consentimiento) queda registrado y no se
 * insiste.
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

const fullName = (p: { firstName: string; lastName: string; secondLastName: string | null }) =>
  [p.firstName, p.lastName, p.secondLastName ?? ""].join(" ").replace(/\s+/g, " ").trim();
const doctorName = (d: { email: string; profile: { firstName: string; lastName: string } | null }) =>
  [d.profile?.firstName ?? "", d.profile?.lastName ?? ""].join(" ").trim() || "tu profesional";
const joinEs = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`);
const longDate = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" }).format(d);
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function actionBlock(url: string) {
  const u = escapeHtml(url);
  return `<div style="margin:24px 0 8px;text-align:center"><a href="${u}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Confirmar, cancelar o pedir otra hora</a></div><p style="font-size:12px;color:#64748b;text-align:center">Si el botón no funciona, copia este enlace: ${u}</p>`;
}

export async function sendAppointmentReminders(options: {
  now?: Date;
  origin: string;
  send?: Sender;
  /** "hourly": solo sedes con horas propias (lo llama el programador cada 5 min); el día anterior va en el cron diario. */
  only?: "hourly";
  /** Solo para pruebas: limita a una sede y a ciertas citas. */
  clinicId?: string;
  appointmentIds?: string[];
}): Promise<JobOutcome> {
  const now = options.now ?? new Date();
  const range = reminderRange(now);

  // Horas por sede: 24 = día anterior; otra = ventana móvil. Se pide hasta 7 días hacia adelante como máximo.
  const settings = await prisma.clinicSettings.findMany({
    where: options.clinicId ? { clinicId: options.clinicId } : {},
    select: { clinicId: true, reminderHoursBefore: true },
  });
  const custom = settings.filter((s) => s.reminderHoursBefore !== 24 && s.reminderHoursBefore > 0 && s.reminderHoursBefore <= 168);
  const customIds = custom.map((s) => s.clinicId);

  const appointments = await prisma.appointment.findMany({
    where: {
      ...(options.clinicId ? { clinicId: options.clinicId } : {}),
      ...(options.appointmentIds ? { id: { in: options.appointmentIds } } : {}),
      status: { in: ["SCHEDULED", "CONFIRMED"] },
      reminderSentAt: null,
      clinic: { isActive: true },
      OR: [
        ...(options.only === "hourly" ? [] : [{ clinicId: { notIn: customIds }, startAt: { gte: range.from, lt: range.to } }]),
        ...custom.map((s) => ({ clinicId: s.clinicId, startAt: { gt: now, lte: new Date(now.getTime() + s.reminderHoursBefore * 3_600_000) } })),
      ],
    },
    select: {
      id: true,
      clinicId: true,
      patientId: true,
      startAt: true,
      patient: { select: { firstName: true, lastName: true, secondLastName: true } },
      doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
      clinic: { select: { name: true } },
    },
    orderBy: { startAt: "asc" },
  });

  // Un mensaje por paciente, sede y día.
  const groups = new Map<string, typeof appointments>();
  for (const a of appointments) {
    const k = `${a.clinicId}|${a.patientId}|${chileDateString(a.startAt)}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  let processed = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const group of Array.from(groups.values())) {
    const first = group[0];
    const ids = group.map((a) => a.id);
    const day = chileDateString(first.startAt);
    const patientName = fullName(first.patient);
    const times = joinEs(group.map((a) => formatChile(a.startAt, "time")));
    const doctors = joinEs(Array.from(new Set(group.map((a) => doctorName(a.doctor)))));

    const tpl = await resolveEmailTemplate(first.clinicId, "APPOINTMENT_REMINDER", {
      patientName,
      doctorName: doctors,
      dateTime: group.length === 1 ? formatChile(first.startAt, "full") : `${longDate(first.startAt)}, a las ${times}`,
      clinicName: first.clinic.name || "Tu clínica",
    });
    // La sede apagó el recordatorio: no se marca, por si lo vuelve a encender antes de la cita.
    if (!tpl.enabled) {
      skipped += group.length;
      continue;
    }

    // Se reservan las citas antes de enviar: si otra corrida llegó primero, no se repite.
    const claim = await prisma.appointment.updateMany({ where: { id: { in: ids }, reminderSentAt: null }, data: { reminderSentAt: now } });
    if (claim.count === 0) {
      skipped += group.length;
      continue;
    }

    const last = group[group.length - 1];
    const link = actionLinkUrl(createActionToken({ c: first.clinicId, p: first.patientId, d: day, exp: Math.floor(last.startAt.getTime() / 1000) }));
    try {
      const result = await MessagingService.send({
        clinicId: first.clinicId,
        patientId: first.patientId,
        channel: "auto",
        template: "recordatorio_cita",
        variables: [first.patient.firstName, first.clinic.name || "tu clínica", longDate(first.startAt), times, doctors, link],
        purpose: "recordatorio",
        emailOverride: { subject: tpl.subject, html: `${tpl.body}${actionBlock(link)}` },
        emailSender: options.send ? (m) => options.send!({ origin: options.origin, to: m.to, subject: m.subject, html: m.html }) : undefined,
      });
      // Se cuentan citas (no mensajes): `detail.messages` dice cuántos mensajes salieron.
      if (result.status === "SENT" || result.status === "QUEUED") processed += group.length;
      else if (result.status === "SKIPPED") skipped += group.length;
      else throw new Error(result.reason ?? "No se pudo enviar.");
    } catch (err) {
      failed += group.length;
      // Se libera para que la próxima corrida lo reintente.
      await prisma.appointment.updateMany({ where: { id: { in: ids }, reminderSentAt: now }, data: { reminderSentAt: null } });
      if (errors.length < 5) errors.push(safeErrorMessage(err));
    }
  }

  return {
    processed,
    failed,
    detail: { day: range.day, total: appointments.length, messages: groups.size, skipped, errors },
  };
}
