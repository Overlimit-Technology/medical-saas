import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { canRunCampaigns, hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { EventError } from "@/server/events/EventsService";
import { bulkProvider, maxRecipients, pauseMs, sendBulkEmail, type BulkProvider } from "./bulkMailer";
import { buildMassEmail } from "./emailTemplate";
import { unsubscribeToken } from "./unsubscribe";
import { affinity } from "@/lib/events/audience";
import { hasConsent } from "@/lib/consent/consent";
import { toE164 } from "@/lib/phone";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";

/**
 * Envíos masivos de un evento o una promoción por correo. Solo administración o quien tenga el permiso de campañas, y solo si la sede
 * los activó y solo a pacientes que aceptaron comunicaciones y tienen correo. El envío se hace por
 * lotes cortos que pide la pantalla (así no choca con el tiempo máximo de una función en Vercel).
 */

const BATCH = 8;
const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;
const canSeePatients = (s: SessionContext) => hasPermission(s.role, s.permissions, "PATIENTS", s.isSuperAdmin === true);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type Target = { eventId?: string | null; promotionId?: string | null };

const eligible = (clinicId: string): Prisma.PatientWhereInput => ({
  clinicId,
  isActive: true,
  communicationsConsent: true,
  AND: [{ email: { not: null } }, { email: { not: "" } }],
});

async function resolveTarget(clinicId: string, target: Target) {
  if (target.eventId) {
    const e = await prisma.clinicEvent.findFirst({ where: { id: target.eventId, clinicId }, select: { id: true, title: true, slug: true, coverUrl: true } });
    if (!e) throw new EventError("No encontramos el evento.", "NOT_FOUND");
    return { kind: "event" as const, ...e };
  }
  if (target.promotionId) {
    const p = await prisma.clinicPromotion.findFirst({ where: { id: target.promotionId, clinicId }, select: { id: true, title: true, slug: true, coverUrl: true } });
    if (!p) throw new EventError("No encontramos la promoción.", "NOT_FOUND");
    return { kind: "promotion" as const, ...p };
  }
  throw new EventError("Falta qué enviar.");
}

/** Título y descripción de lo que se envía: con eso se ordena a quién le puede interesar. */
async function targetText(clinicId: string, target: Target) {
  const select = { title: true, description: true } as const;
  const t = target.eventId
    ? await prisma.clinicEvent.findFirst({ where: { id: target.eventId, clinicId }, select })
    : target.promotionId
      ? await prisma.clinicPromotion.findFirst({ where: { id: target.promotionId, clinicId }, select })
      : null;
  return t ? `${t.title} ${t.description}` : "";
}

export class MassSendService {
  /** Estado para Configuración y para el botón "Enviar a pacientes". */
  static async status(session: SessionContext) {
    const [settings, consented, emailable, total] = await Promise.all([
      prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { massMessagingEnabled: true } }),
      prisma.patient.count({ where: { clinicId: session.clinicId, isActive: true, communicationsConsent: true } }),
      prisma.patient.count({ where: eligible(session.clinicId) }),
      prisma.patient.count({ where: { clinicId: session.clinicId, isActive: true } }),
    ]);
    const provider = bulkProvider();
    const enabled = settings?.massMessagingEnabled ?? false;
    return {
      enabled,
      provider,
      maxRecipients: maxRecipients(provider),
      patients: { total, consented, emailable },
      isAdmin: isAdmin(session),
      canRun: canRunCampaigns(session),
      canSend: enabled && canRunCampaigns(session),
      canWhatsApp: enabled && canRunCampaigns(session) && hasPermission(session.role, session.permissions, "CHAT_META", session.isSuperAdmin === true),
      seesPatients: canSeePatients(session),
    };
  }

  static async setEnabled(session: SessionContext, enabled: boolean) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración activa los envíos masivos.");
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, massMessagingEnabled: enabled },
      update: { massMessagingEnabled: enabled },
    });
    const admin = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    await AuditService.log("ENVIOS_MASIVOS_CONFIG", admin?.email ?? session.userId, `Sede ${session.clinicId}: ${enabled ? "activados" : "apagados"}`);
    return this.status(session);
  }

  /** Pacientes a los que se les puede enviar, con filtros. Marca a quienes ya recibieron este evento o promoción. */
  static async audience(session: SessionContext, opts: Target & { doctorId?: string | null; months?: number | null; q?: string | null; channel?: "email" | "whatsapp" }, now = new Date()) {
    if (!canRunCampaigns(session)) throw new Error("Acceso denegado: tu cuenta no puede hacer envíos a muchas personas.");
    const appointment: Prisma.AppointmentWhereInput = {};
    // Con quién o en qué se atendió alguien es un dato de salud: quien solo hace campañas no filtra ni lo lee.
    const seesPatients = canSeePatients(session);
    const doctorId = seesPatients ? opts.doctorId : null;
    if (doctorId) appointment.doctorId = doctorId;
    if (opts.months) appointment.startAt = { gte: new Date(now.getTime() - opts.months * 30 * 86_400_000) };
    const q = opts.q?.trim();
    const where: Prisma.PatientWhereInput = {
      ...(opts.channel === "whatsapp"
        ? { clinicId: session.clinicId, isActive: true, communicationsConsent: true, AND: [{ phone: { not: null } }, { phone: { not: "" } }] }
        : eligible(session.clinicId)),
      ...(doctorId || opts.months ? { appointments: { some: appointment } } : {}),
      ...(q
        ? {
            OR: [
              { firstName: { contains: q, mode: "insensitive" } },
              { lastName: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { runNormalized: { contains: q.replace(/[.\-\s]/g, "").toUpperCase() } },
            ],
          }
        : {}),
    };
    const [patients, alreadySent, totals, text] = await Promise.all([
      prisma.patient.findMany({
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          channelConsent: true,
          communicationsConsent: true,
          consentAcceptedAt: true,
          interests: true,
          appointments: { orderBy: { startAt: "desc" }, take: 1, select: { startAt: true } },
          patientTreatments: { orderBy: { performedAt: "desc" }, take: 30, select: { treatment: { select: { name: true } } } },
          eventRegistrations: { where: { status: "ATTENDED" }, select: { id: true } },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        take: 1000,
      }),
      opts.eventId || opts.promotionId
        ? prisma.massSendRecipient.findMany({
            where: {
              status: "SENT",
              send: { clinicId: session.clinicId, ...(opts.eventId ? { eventId: opts.eventId } : { promotionId: opts.promotionId }) },
            },
            select: { patientId: true },
          })
        : Promise.resolve([]),
      this.status(session),
      targetText(session.clinicId, opts),
    ]);
    const sentSet = new Set(alreadySent.map((r) => r.patientId));
    return {
      items: patients
        .flatMap((p) => {
          const phone = toE164(p.phone);
          const declined = (p.channelConsent as { whatsapp?: boolean } | null)?.whatsapp === false;
          if (opts.channel === "whatsapp" && (!phone || declined || !hasConsent(p))) return [];
          const { score, reasons } = affinity({ attended: p.eventRegistrations.length, treatments: seesPatients ? p.patientTreatments.map((t) => t.treatment.name) : [], interests: p.interests }, text);
          return [{
            id: p.id,
            name: `${p.firstName} ${p.lastName}`.trim(),
            email: p.email ?? "",
            phone: opts.channel === "whatsapp" ? phone : null,
            lastVisit: p.appointments[0]?.startAt.toISOString() ?? null,
            alreadySent: sentSet.has(p.id),
            score,
            reasons,
          }];
        })
        // Primero los más dispuestos; con el mismo puntaje queda el orden alfabético.
        .sort((a, b) => b.score - a.score),
      status: totals,
    };
  }

  static async create(session: SessionContext, input: Target & { subject: string; message: string; patientIds: string[]; steps?: { subject: string; message: string; sendAt: string }[] }) {
    const status = await this.status(session);
    if (!canRunCampaigns(session)) throw new Error("Acceso denegado: tu cuenta no puede hacer envíos a muchas personas.");
    if (!status.enabled) throw new EventError("Los envíos masivos están apagados. Actívalos en Configuración → Comunicaciones.");
    const target = await resolveTarget(session.clinicId, input);

    const ids = Array.from(new Set(input.patientIds));
    const patients = await prisma.patient.findMany({ where: { ...eligible(session.clinicId), id: { in: ids } }, select: { id: true, email: true } });
    if (!patients.length) throw new EventError("Ninguno de los pacientes elegidos acepta recibir comunicaciones por correo.");
    if (patients.length > status.maxRecipients) {
      throw new EventError(
        status.provider === "gmail"
          ? `Con el correo actual se puede enviar a ${status.maxRecipients} pacientes por vez. Elige menos o activa Resend.`
          : `Se puede enviar a ${status.maxRecipients} pacientes por vez.`
      );
    }

    const schedule = input.steps?.map((step) => ({ ...step, scheduledAt: new Date(step.sendAt) }));
    if (schedule) {
      const now = Date.now();
      if (!process.env.CRON_SECRET || !configuredAppOrigin()) throw new EventError("La programación de campañas aún no está habilitada.");
      if (schedule.some((step, i) => {
        const time = step.scheduledAt.getTime();
        return !Number.isFinite(time) || time <= now || time > now + 90 * 86_400_000 ||
          (i > 0 && time <= schedule[i - 1].scheduledAt.getTime());
      })) throw new EventError("Ordena los envíos por fecha y elige fechas dentro de los próximos 90 días.");
    }
    const sequenceId = schedule ? randomUUID() : null;
    const plan = schedule ?? [{ subject: input.subject, message: input.message, scheduledAt: null }];
    const sends = await prisma.$transaction(plan.map((step) => prisma.massSend.create({
      data: {
        clinicId: session.clinicId,
        channel: "EMAIL",
        eventId: target.kind === "event" ? target.id : null,
        promotionId: target.kind === "promotion" ? target.id : null,
        subject: step.subject.trim(),
        message: step.message.trim(),
        scheduledAt: step.scheduledAt,
        sequenceId,
        provider: status.provider,
        total: patients.length,
        createdById: session.userId,
        recipients: { createMany: { data: patients.map((p) => ({ patientId: p.id, email: (p.email as string).trim().toLowerCase() })) } },
      },
      select: { id: true, total: true },
    })));
    const admin = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    await AuditService.log("ENVIO_MASIVO", admin?.email ?? session.userId, `Sede ${session.clinicId}: «${target.title}» a ${patients.length} pacientes por correo (${status.provider}).`);
    return { ...sends[0], sequenceId };
  }

  /** Envía el siguiente lote. La pantalla lo llama hasta que `done` sea true. */
  static async processBatch(session: SessionContext, sendId: string, origin: string) {
    if (!canRunCampaigns(session)) throw new Error("Acceso denegado: tu cuenta no puede hacer envíos a muchas personas.");
    const send = await prisma.massSend.findFirst({
      where: { id: sendId, clinicId: session.clinicId },
      include: {
        event: { select: { slug: true, coverUrl: true } },
        promotion: { select: { slug: true, coverUrl: true } },
        clinic: { select: { name: true, email: true, logo: true, settings: { select: { brandColor: true } } } },
      },
    });
    if (!send) throw new EventError("No encontramos el envío.", "NOT_FOUND");

    if (send.scheduledAt && send.scheduledAt > new Date()) throw new EventError("Aún no llega la fecha del envío.");
    if (send.status === "SENDING") {
      if (send.sequenceId && send.scheduledAt) {
        const previous = await prisma.massSend.findFirst({
          where: { clinicId: session.clinicId, sequenceId: send.sequenceId, status: "SENDING", scheduledAt: { lt: send.scheduledAt } },
          select: { id: true },
        });
        if (previous) throw new EventError("Aún se está procesando el correo anterior.");
      }
      if (send.sequenceId) {
        await prisma.massSendRecipient.updateMany({
          where: { sendId: send.id, status: "PENDING", claimedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
          data: { status: "FAILED", error: "El envío se interrumpió y no se pudo confirmar." },
        });
      }
      // Se toman los pendientes con un candado de fila: dos pestañas no mandan el mismo correo.
      const claimed = await prisma.$queryRaw<{ id: string; patientId: string; email: string }[]>`
        UPDATE "MassSendRecipient" SET "claimedAt" = now()
        WHERE id IN (
          SELECT id FROM "MassSendRecipient"
          WHERE "sendId" = ${send.id} AND status = 'PENDING' AND ("claimedAt" IS NULL OR (${send.sequenceId === null} AND "claimedAt" < now() - interval '3 minutes'))
          ORDER BY id
          LIMIT ${BATCH}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, "patientId", email`;

      if (claimed.length) {
        const names = await prisma.patient.findMany({ where: { id: { in: claimed.map((c) => c.patientId) } }, select: { id: true, firstName: true } });
        const provider = send.provider as BulkProvider;
        const path = send.event ? `/e/${send.event.slug}` : send.promotion ? `/p/${send.promotion.slug}` : "";
        const coverUrl = send.event?.coverUrl ?? send.promotion?.coverUrl ?? null;
        for (let index = 0; index < claimed.length; index++) {
          const r = claimed[index];
          const patient = await prisma.patient.findFirst({
            where: { ...eligible(session.clinicId), id: r.patientId },
            select: { email: true },
          });
          if (patient?.email?.trim().toLowerCase() !== r.email) {
            await prisma.massSendRecipient.update({ where: { id: r.id }, data: { status: "FAILED", error: "Consentimiento o correo no vigente." } });
            continue;
          }
          const token = unsubscribeToken(r.patientId);
          const { html, text } = buildMassEmail({
            clinicName: send.clinic.name,
            brandColor: send.clinic.settings?.brandColor ?? null,
            logoUrl: send.clinic.logo && /^https:\/\//.test(send.clinic.logo) ? send.clinic.logo : null,
            coverUrl,
            firstName: names.find((n) => n.id === r.patientId)?.firstName ?? "",
            message: send.message,
            ctaLabel: send.event ? "Ver el evento e inscribirme" : "Ver la promoción",
            ctaUrl: `${origin}${path}?ref=email`,
            unsubscribeUrl: `${origin}/baja/${token}`,
          });
          try {
            await sendBulkEmail({
              provider,
              to: r.email,
              subject: send.subject,
              html,
              text,
              fromName: send.clinic.name,
              replyTo: send.clinic.email,
              unsubscribeUrl: `${origin}/api/public/unsubscribe?token=${encodeURIComponent(token)}`,
            });
            await prisma.massSendRecipient.update({ where: { id: r.id }, data: { status: "SENT", sentAt: new Date(), error: null } });
          } catch (error) {
            await prisma.massSendRecipient.update({
              where: { id: r.id },
              data: { status: "FAILED", error: (error instanceof Error ? error.message : "No se pudo enviar.").slice(0, 300) },
            });
          }
          if (index < claimed.length - 1) await sleep(pauseMs(provider));
        }
      }
    }

    const counts = await prisma.massSendRecipient.groupBy({ by: ["status"], where: { sendId: send.id }, _count: { _all: true } });
    const count = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
    const pending = count("PENDING");
    const done = pending === 0;
    await prisma.massSend.update({
      where: { id: send.id },
      data: {
        sentCount: count("SENT"),
        failedCount: count("FAILED"),
        ...(done && send.status === "SENDING" ? { status: "SENT", finishedAt: new Date() } : {}),
      },
    });
    return { total: send.total, sent: count("SENT"), failed: count("FAILED"), pending, done };
  }

  static async history(session: SessionContext, target: Target) {
    if (!canRunCampaigns(session)) return [];
    const rows = await prisma.massSend.findMany({
      where: {
        clinicId: session.clinicId,
        ...(target.eventId ? { eventId: target.eventId } : {}),
        ...(target.promotionId ? { promotionId: target.promotionId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        subject: true,
        status: true,
        total: true,
        sentCount: true,
        scheduledAt: true,
        sequenceId: true,
        failedCount: true,
        provider: true,
        createdAt: true,
        event: { select: { title: true } },
        promotion: { select: { title: true } },
        createdBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      subject: r.subject,
      status: r.status,
      total: r.total,
      sent: r.sentCount,
      scheduledAt: r.scheduledAt?.toISOString() ?? null,
      sequenceId: r.sequenceId,
      failed: r.failedCount,
      provider: r.provider,
      createdAt: r.createdAt.toISOString(),
      about: r.event?.title ?? r.promotion?.title ?? null,
      by: `${r.createdBy.profile?.firstName ?? ""} ${r.createdBy.profile?.lastName ?? ""}`.trim() || r.createdBy.email,
    }));
  }
}
