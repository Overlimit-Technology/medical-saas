import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { shortName } from "@/lib/tasks/catalog";
import {
  SURVEY_DAYS_VALID,
  SURVEY_SEND_WINDOW_HOURS,
  cleanComment,
  computeStats,
  isValidScore,
  surveyState,
} from "@/lib/surveys";
import { AuditService } from "@/server/audit/AuditService";
import { MessagingService } from "@/server/messaging/MessagingService";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";

/**
 * Encuesta de satisfacción (después de una atención). El paciente responde por un enlace personal,
 * sin cuenta. Como en el portal, solo se guarda el hash del token: si la base se filtra, los enlaces
 * no sirven. La encuesta no pide ni muestra nada clínico: nota de 1 a 5 y un comentario opcional.
 */

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");
const DAY_MS = 86_400_000;

export class SurveyError extends Error {
  constructor(message: string, readonly code: "not_found" | "not_attended" | "already_answered" | "expired" | "invalid" = "invalid") {
    super(message);
  }
}

const fullName = (p: { firstName?: string | null; lastName?: string | null } | null | undefined) =>
  [p?.firstName, p?.lastName].filter(Boolean).join(" ").trim();

const dayLabel = (d: Date) =>
  new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" }).format(d);

export class SurveyService {
  static surveyPath(token: string) {
    return `/encuesta/${token}`;
  }

  static async isEnabled(clinicId: string) {
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { satisfactionSurveyEnabled: true } });
    return s?.satisfactionSurveyEnabled ?? true;
  }

  /**
   * Enlace para mandar a mano (WhatsApp). Solo para citas atendidas de la sede. Si ya había una
   * encuesta sin responder, se cambia el token (el enlace anterior deja de servir) y se renueva el plazo.
   */
  static async createLink(input: { clinicId: string; appointmentId: string; userId: string; now?: Date }) {
    const now = input.now ?? new Date();
    const appt = await prisma.appointment.findFirst({
      where: { id: input.appointmentId, clinicId: input.clinicId },
      select: { id: true, status: true, patientId: true, satisfactionSurvey: { select: { id: true, respondedAt: true } } },
    });
    if (!appt) throw new SurveyError("No encontramos esta cita.", "not_found");
    if (appt.status !== "COMPLETED") throw new SurveyError("La encuesta se envía cuando la cita ya fue atendida.", "not_attended");
    if (appt.satisfactionSurvey?.respondedAt) throw new SurveyError("El paciente ya respondió la encuesta de esta cita.", "already_answered");

    const token = newToken();
    const expiresAt = new Date(now.getTime() + SURVEY_DAYS_VALID * DAY_MS);
    await prisma.satisfactionSurvey.upsert({
      where: { appointmentId: appt.id },
      create: {
        clinicId: input.clinicId,
        appointmentId: appt.id,
        patientId: appt.patientId,
        tokenHash: hash(token),
        channel: "LINK",
        sentAt: now,
        expiresAt,
        createdById: input.userId,
      },
      update: { tokenHash: hash(token), channel: "LINK", sentAt: now, expiresAt, createdById: input.userId },
    });
    await AuditService.log("survey.link", input.userId, `clinic=${input.clinicId} appointment=${appt.id}`).catch(() => undefined);
    return { token, expiresAt };
  }

  /** Lo que ve el paciente al abrir el enlace: solo su nombre, el profesional, la fecha y la sede. */
  static async getPublic(token: string, now = new Date()) {
    const s = await prisma.satisfactionSurvey.findUnique({
      where: { tokenHash: hash(token) },
      select: {
        respondedAt: true,
        expiresAt: true,
        score: true,
        patient: { select: { firstName: true } },
        appointment: { select: { startAt: true, doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } } },
        clinic: { select: { name: true, logo: true, isActive: true, settings: { select: { brandColor: true, googleReviewUrl: true, satisfactionSurveyEnabled: true } } } },
      },
    });
    if (!s || !s.clinic.isActive) throw new SurveyError("No encontramos esta encuesta.", "not_found");
    const state = s.clinic.settings?.satisfactionSurveyEnabled === false && !s.respondedAt ? "expired" : surveyState(s, now);
    return {
      state,
      score: s.score,
      patientFirstName: (s.patient.firstName ?? "").trim().split(/\s+/)[0] ?? "",
      doctorName: fullName(s.appointment.doctor.profile) || "tu profesional",
      dateLabel: dayLabel(s.appointment.startAt),
      clinic: {
        name: s.clinic.name,
        logoUrl: s.clinic.logo && /^https:\/\//.test(s.clinic.logo) ? s.clinic.logo : null,
        brandColor: s.clinic.settings?.brandColor ?? null,
        // A todos por igual, sin importar la nota (Google no permite pedir reseñas solo a los contentos).
        reviewUrl: s.clinic.settings?.googleReviewUrl ?? null,
      },
    };
  }

  /** Guarda la respuesta una sola vez (si dos envíos llegan juntos, el segundo no pisa al primero). */
  static async respond(token: string, input: { score: unknown; comment?: unknown }, now = new Date()) {
    if (!isValidScore(input.score)) throw new SurveyError("Elige una nota de 1 a 5.", "invalid");
    const s = await prisma.satisfactionSurvey.findUnique({
      where: { tokenHash: hash(token) },
      select: { id: true, clinicId: true, respondedAt: true, expiresAt: true, clinic: { select: { isActive: true, settings: { select: { satisfactionSurveyEnabled: true } } } } },
    });
    if (!s || !s.clinic.isActive) throw new SurveyError("No encontramos esta encuesta.", "not_found");
    if (s.respondedAt) throw new SurveyError("Esta encuesta ya fue respondida. ¡Gracias!", "already_answered");
    if (surveyState(s, now) === "expired" || s.clinic.settings?.satisfactionSurveyEnabled === false) {
      throw new SurveyError("Esta encuesta ya cerró.", "expired");
    }
    const r = await prisma.satisfactionSurvey.updateMany({
      where: { id: s.id, respondedAt: null },
      data: { respondedAt: now, score: input.score, comment: cleanComment(input.comment) },
    });
    if (r.count === 0) throw new SurveyError("Esta encuesta ya fue respondida. ¡Gracias!", "already_answered");
    await AuditService.log("survey.respond", "paciente", `clinic=${s.clinicId} survey=${s.id} score=${input.score}`).catch(() => undefined);
    return { ok: true as const };
  }

  /**
   * Envío automático (cron diario). Citas atendidas que terminaron en las últimas SURVEY_SEND_WINDOW_HOURS
   * horas, sin encuesta, de pacientes con correo o teléfono que no apagaron las encuestas, en sedes con
   * la encuesta encendida y la plantilla activa. Sale por `MessagingService`: WhatsApp si la sede lo tiene
   * conectado y la plantilla `encuesta` aprobada, si no por correo (con el texto propio de la sede).
   */
  static async sendDue(opts: { origin: string; now?: Date; limit?: number; clinicId?: string; emailSender?: Parameters<typeof MessagingService.send>[0]["emailSender"] }) {
    const now = opts.now ?? new Date();
    const since = new Date(now.getTime() - SURVEY_SEND_WINDOW_HOURS * 3_600_000);
    const appointments = await prisma.appointment.findMany({
      where: {
        ...(opts.clinicId ? { clinicId: opts.clinicId } : {}),
        status: "COMPLETED",
        endAt: { gte: since, lte: now },
        satisfactionSurvey: null,
        clinic: { isActive: true, OR: [{ settings: null }, { settings: { satisfactionSurveyEnabled: true } }] },
        // 2.6: la encuesta es una finalidad propia (no publicidad): basta con no haberla apagado en «Mis avisos».
        // El consentimiento único y el de cada canal los revisa `MessagingService` (policy.ts).
        patient: {
          isActive: true,
          AND: [{ OR: [{ surveysConsent: null }, { surveysConsent: true }] }, { OR: [{ email: { not: null } }, { phone: { not: null } }] }],
        },
      },
      select: {
        id: true,
        clinicId: true,
        startAt: true,
        patientId: true,
        patient: { select: { email: true, phone: true, firstName: true, lastName: true } },
        doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
        clinic: { select: { name: true } },
      },
      orderBy: { endAt: "asc" },
      take: opts.limit ?? 300,
    });

    let sent = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (const a of appointments) {
      if (!a.patient.email?.trim() && !a.patient.phone?.trim()) {
        skipped++;
        continue;
      }
      const token = newToken();
      let surveyId: string;
      try {
        const created = await prisma.satisfactionSurvey.create({
          data: {
            clinicId: a.clinicId,
            appointmentId: a.id,
            patientId: a.patientId,
            tokenHash: hash(token),
            channel: "EMAIL",
            sentAt: now,
            expiresAt: new Date(now.getTime() + SURVEY_DAYS_VALID * DAY_MS),
          },
          select: { id: true },
        });
        surveyId = created.id;
      } catch {
        skipped++; // Otra corrida (o un enlace manual) la creó al mismo tiempo.
        continue;
      }
      try {
        const firstName = a.patient.firstName.trim().split(/\s+/)[0] ?? "";
        const url = `${opts.origin}${SurveyService.surveyPath(token)}`;
        const tpl = await resolveEmailTemplate(
          a.clinicId,
          "SATISFACTION_SURVEY",
          {
            patientName: firstName,
            doctorName: fullName(a.doctor.profile) || "tu profesional",
            dateTime: dayLabel(a.startAt),
            clinicName: a.clinic.name,
          },
          { clinicName: a.clinic.name, cta: { url, label: "Responder la encuesta" } },
        );
        if (!tpl.enabled) {
          await prisma.satisfactionSurvey.delete({ where: { id: surveyId } });
          skipped++;
          continue;
        }
        const result = await MessagingService.send({
          clinicId: a.clinicId,
          patientId: a.patientId,
          channel: "auto",
          template: "encuesta",
          variables: [firstName, a.clinic.name, url],
          purpose: "encuesta",
          emailOverride: { subject: tpl.subject, html: tpl.body },
          emailSender: opts.emailSender,
        });
        if (result.status === "SKIPPED") {
          // Sin canal permitido (sin consentimiento, baja o sin datos): no queda encuesta y no se reintenta en vano.
          await prisma.satisfactionSurvey.delete({ where: { id: surveyId } });
          skipped++;
          continue;
        }
        if (result.status === "FAILED") throw new Error(result.reason ?? "No se pudo enviar.");
        if (result.channel === "whatsapp") {
          await prisma.satisfactionSurvey.update({ where: { id: surveyId }, data: { channel: "WHATSAPP" } });
        }
        sent++;
      } catch (error) {
        // Sin enviar no queda la encuesta: la próxima corrida lo vuelve a intentar.
        await prisma.satisfactionSurvey.delete({ where: { id: surveyId } }).catch(() => undefined);
        errors.push(`${shortName(a.patient)}: ${error instanceof Error ? error.message : "error"}`);
      }
    }
    if (sent) await AuditService.log("survey.send", "sistema", `enviadas=${sent}`).catch(() => undefined);
    return { total: appointments.length, sent, skipped, errors };
  }

  /**
   * Resultados de la sede en un período (por defecto, los últimos 30 días). Los comentarios con el
   * nombre del paciente solo van si `withComments` (el llamador decide: hoy, solo el Administrador).
   */
  static async summary(clinicId: string, opts: { days?: number; now?: Date; withComments?: boolean } = {}) {
    const now = opts.now ?? new Date();
    const days = opts.days ?? 30;
    const from = chileLocalToDate(chileDateString(new Date(now.getTime() - (days - 1) * DAY_MS)), "00:00");
    const rows = await prisma.satisfactionSurvey.findMany({
      where: { clinicId, sentAt: { gte: from, lte: now } },
      select: {
        id: true,
        score: true,
        comment: true,
        respondedAt: true,
        patient: { select: { firstName: true, lastName: true } },
        appointment: { select: { startAt: true, doctorId: true, doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } } },
      },
      orderBy: { sentAt: "desc" },
    });

    const byDoctor = new Map<string, { name: string; rows: typeof rows }>();
    for (const r of rows) {
      const key = r.appointment.doctorId;
      const entry = byDoctor.get(key) ?? { name: fullName(r.appointment.doctor.profile) || r.appointment.doctor.email, rows: [] };
      entry.rows.push(r);
      byDoctor.set(key, entry);
    }

    const answered = rows.filter((r) => r.respondedAt && isValidScore(r.score));
    return {
      days,
      enabled: await SurveyService.isEnabled(clinicId),
      stats: computeStats(rows),
      professionals: Array.from(byDoctor.entries())
        .map(([id, e]) => ({ id, name: e.name, ...computeStats(e.rows) }))
        .filter((p) => p.responded > 0)
        .sort((a, b) => (b.average ?? 0) - (a.average ?? 0) || b.responded - a.responded),
      comments: opts.withComments
        ? answered
            .filter((r) => r.comment || (r.score ?? 5) <= 2)
            .slice(0, 30)
            .map((r) => ({
              id: r.id,
              score: r.score as number,
              comment: r.comment,
              respondedAt: r.respondedAt!.toISOString(),
              patient: shortName(r.patient),
              doctor: fullName(r.appointment.doctor.profile) || r.appointment.doctor.email,
            }))
        : null,
    };
  }

  static async setEnabled(clinicId: string, enabled: boolean, userId: string) {
    await prisma.clinicSettings.upsert({
      where: { clinicId },
      create: { clinicId, satisfactionSurveyEnabled: enabled },
      update: { satisfactionSurveyEnabled: enabled },
    });
    // El correo de la encuesta tenía su propio interruptor: ahora los dos dicen siempre lo mismo.
    await prisma.emailTemplate.updateMany({ where: { eventType: "SATISFACTION_SURVEY", clinicSettings: { clinicId } }, data: { enabled } });
    await AuditService.log("survey.config", userId, `clinic=${clinicId} enabled=${enabled}`).catch(() => undefined);
  }
}
