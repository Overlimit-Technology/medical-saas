import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { EventError } from "@/server/events/EventsService";
import { bulkProvider, maxRecipients, pauseMs, sendBulkEmail, type BulkProvider } from "./bulkMailer";
import { buildMassEmail } from "./emailTemplate";
import { unsubscribeToken } from "./unsubscribe";

/**
 * Envíos masivos de un evento o una promoción por correo. Solo administración, solo si la sede
 * los activó y solo a pacientes que aceptaron comunicaciones y tienen correo. El envío se hace por
 * lotes cortos que pide la pantalla (así no choca con el tiempo máximo de una función en Vercel).
 */

const BATCH = 8;
const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;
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
      canSend: enabled && isAdmin(session),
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
  static async audience(session: SessionContext, opts: Target & { doctorId?: string | null; months?: number | null; q?: string | null }, now = new Date()) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración hace envíos masivos.");
    const appointment: Prisma.AppointmentWhereInput = {};
    if (opts.doctorId) appointment.doctorId = opts.doctorId;
    if (opts.months) appointment.startAt = { gte: new Date(now.getTime() - opts.months * 30 * 86_400_000) };
    const q = opts.q?.trim();
    const where: Prisma.PatientWhereInput = {
      ...eligible(session.clinicId),
      ...(opts.doctorId || opts.months ? { appointments: { some: appointment } } : {}),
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
    const [patients, alreadySent, totals] = await Promise.all([
      prisma.patient.findMany({
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          appointments: { orderBy: { startAt: "desc" }, take: 1, select: { startAt: true } },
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
    ]);
    const sentSet = new Set(alreadySent.map((r) => r.patientId));
    return {
      items: patients.map((p) => ({
        id: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        email: p.email as string,
        lastVisit: p.appointments[0]?.startAt.toISOString() ?? null,
        alreadySent: sentSet.has(p.id),
      })),
      status: totals,
    };
  }

  static async create(session: SessionContext, input: Target & { subject: string; message: string; patientIds: string[] }) {
    const status = await this.status(session);
    if (!status.isAdmin) throw new Error("Acceso denegado: solo administración hace envíos masivos.");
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

    const send = await prisma.massSend.create({
      data: {
        clinicId: session.clinicId,
        channel: "EMAIL",
        eventId: target.kind === "event" ? target.id : null,
        promotionId: target.kind === "promotion" ? target.id : null,
        subject: input.subject.trim(),
        message: input.message.trim(),
        provider: status.provider,
        total: patients.length,
        createdById: session.userId,
        recipients: { createMany: { data: patients.map((p) => ({ patientId: p.id, email: (p.email as string).trim().toLowerCase() })) } },
      },
      select: { id: true, total: true },
    });
    const admin = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    await AuditService.log("ENVIO_MASIVO", admin?.email ?? session.userId, `Sede ${session.clinicId}: «${target.title}» a ${patients.length} pacientes por correo (${status.provider}).`);
    return send;
  }

  /** Envía el siguiente lote. La pantalla lo llama hasta que `done` sea true. */
  static async processBatch(session: SessionContext, sendId: string, origin: string) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración hace envíos masivos.");
    const send = await prisma.massSend.findFirst({
      where: { id: sendId, clinicId: session.clinicId },
      include: {
        event: { select: { slug: true, coverUrl: true } },
        promotion: { select: { slug: true, coverUrl: true } },
        clinic: { select: { name: true, email: true, logo: true, settings: { select: { brandColor: true } } } },
      },
    });
    if (!send) throw new EventError("No encontramos el envío.", "NOT_FOUND");

    if (send.status === "SENDING") {
      // Se toman los pendientes con un candado de fila: dos pestañas no mandan el mismo correo.
      const claimed = await prisma.$queryRaw<{ id: string; patientId: string; email: string }[]>`
        UPDATE "MassSendRecipient" SET "claimedAt" = now()
        WHERE id IN (
          SELECT id FROM "MassSendRecipient"
          WHERE "sendId" = ${send.id} AND status = 'PENDING' AND ("claimedAt" IS NULL OR "claimedAt" < now() - interval '3 minutes')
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
    if (!isAdmin(session)) return [];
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
      failed: r.failedCount,
      provider: r.provider,
      createdAt: r.createdAt.toISOString(),
      about: r.event?.title ?? r.promotion?.title ?? null,
      by: `${r.createdBy.profile?.firstName ?? ""} ${r.createdBy.profile?.lastName ?? ""}`.trim() || r.createdBy.email,
    }));
  }
}
