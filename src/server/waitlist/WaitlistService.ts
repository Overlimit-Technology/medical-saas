import { FROM_WAITLIST } from "@/lib/agenda/visitNote";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { chileDateString, formatChile, readableDay } from "@/lib/chileTime";
import { quietUntil } from "@/lib/quietHours";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";
import { BookingService, SLOT_TRANSACTION } from "@/server/booking/BookingService";
import { MessagingService } from "@/server/messaging/MessagingService";
import { publicAppUrl } from "@/server/appointments/actionLink";
import { professionalName } from "@/lib/people/professionalName";

/**
 * PA16 · Lista de espera de citas.
 *
 * Cuando se libera un cupo (el paciente cancela o cambia de hora, recepción cancela), se busca a los inscritos que
 * calzan (ese profesional o cualquiera de la misma atención, rango de fechas, mañana/tarde, sin otra cita a esa hora), por prioridad y
 * antigüedad, y se le ofrece a un grupo (3 por defecto) con un enlace. El primero que acepta se queda la hora: la
 * aceptación corre bajo el mismo candado por sede que la reserva y además hay un índice único parcial (una sola
 * oferta ACCEPTED por cupo). A los demás les aparece «ya fue tomada». Si nadie acepta antes del vencimiento
 * (30 min por defecto; si el aviso cae en horas de silencio, el plazo corre desde que se envía), pasa al grupo
 * siguiente. Solo se guarda el hash del token.
 */
export type WaitlistStatus = "ACTIVE" | "OFFERED" | "BOOKED" | "EXPIRED" | "CANCELLED";
export type TimePreference = "any" | "morning" | "afternoon";
export type FreedSlot = { clinicId: string; doctorId: string; startAt: Date; endAt: Date };

export class WaitlistError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "WaitlistError";
  }
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const slotKeyOf = (s: { clinicId: string; doctorId: string; startAt: Date }) => `${s.clinicId}|${s.doctorId}|${s.startAt.toISOString()}`;
const AFTERNOON_FROM = 13 * 60;
const minutesOfDay = (d: Date) => {
  const [h, m] = formatChile(d, "time").split(":").map(Number);
  return h * 60 + m;
};

/** Regla pura: ¿la inscripción calza con el cupo? (sin mirar la agenda del paciente). `area` es lo que atiende el profesional del cupo. */
export function entryMatches(
  entry: { doctorId: string | null; area?: string | null; fromDate: string; toDate: string; timePreference: string; status: string },
  slot: { doctorId: string; startAt: Date; area?: string | null },
) {
  if (entry.status !== "ACTIVE") return false;
  if (entry.doctorId && entry.doctorId !== slot.doctorId) return false;
  // Quien espera kinesiología con «cualquiera» no recibe una hora de psicología.
  if (!entry.doctorId && entry.area && entry.area !== slot.area) return false;
  const day = chileDateString(slot.startAt);
  if (day < entry.fromDate || day > entry.toDate) return false;
  const minute = minutesOfDay(slot.startAt);
  if (entry.timePreference === "morning" && minute >= AFTERNOON_FROM) return false;
  if (entry.timePreference === "afternoon" && minute < AFTERNOON_FROM) return false;
  return true;
}

async function settingsOf(clinicId: string) {
  const s = await prisma.clinicSettings.findUnique({
    where: { clinicId },
    select: { waitlistOfferMinutes: true, waitlistGroupSize: true, crmQuietStart: true, crmQuietEnd: true },
  });
  return {
    offerMinutes: s?.waitlistOfferMinutes && s.waitlistOfferMinutes >= 5 && s.waitlistOfferMinutes <= 24 * 60 ? s.waitlistOfferMinutes : 30,
    groupSize: s?.waitlistGroupSize && s.waitlistGroupSize >= 1 && s.waitlistGroupSize <= 10 ? s.waitlistGroupSize : 3,
    quietStart: s?.crmQuietStart ?? null,
    quietEnd: s?.crmQuietEnd ?? null,
  };
}

const longDate = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" }).format(d);

export const WaitlistService = {
  async add(input: {
    clinicId: string;
    patientId: string;
    doctorId?: string | null;
    /** Sin profesional: de qué atención (`areaOf`). null = de cualquiera. */
    area?: string | null;
    fromDate: string;
    toDate: string;
    timePreference?: TimePreference;
    priority?: number;
    notes?: string | null;
    source?: "reception" | "booking";
    createdById?: string | null;
  }) {
    if (input.toDate < input.fromDate) throw new WaitlistError("La fecha final no puede ser anterior a la inicial.");
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId, isActive: true }, select: { id: true, firstName: true, lastName: true } });
    if (!patient) throw new WaitlistError("Paciente no encontrado.", 404);
    if (input.doctorId) {
      const doctor = await prisma.user.findFirst({ where: { id: input.doctorId, clinicMemberships: { some: { clinicId: input.clinicId, status: "ACTIVE" } } }, select: { id: true } });
      if (!doctor) throw new WaitlistError("Profesional no encontrado en la sede.", 404);
    }
    const area = input.doctorId ? null : input.area || null;
    const dup = await prisma.waitlistEntry.findFirst({
      where: { clinicId: input.clinicId, patientId: input.patientId, doctorId: input.doctorId ?? null, area, status: { in: ["ACTIVE", "OFFERED"] } },
      select: { id: true },
    });
    if (dup) throw new WaitlistError(input.doctorId ? "Ya está en la lista de espera con ese profesional." : "Ya está en la lista de espera para esa atención.", 409);
    const entry = await prisma.waitlistEntry.create({
      data: {
        clinicId: input.clinicId,
        patientId: input.patientId,
        doctorId: input.doctorId ?? null,
        area,
        fromDate: input.fromDate,
        toDate: input.toDate,
        timePreference: input.timePreference ?? "any",
        priority: Math.max(0, Math.min(input.priority ?? 0, 2)),
        notes: input.notes?.trim() || null,
        source: input.source ?? "reception",
        createdById: input.createdById ?? null,
      },
    });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.createdById ?? null,
      actorName: input.createdById ? undefined : "Paciente",
      module: "agenda",
      action: "waitlist_added",
      entityType: "waitlist_entry",
      entityId: entry.id,
      summary: `Inscribió a ${patient.firstName} ${patient.lastName} en la lista de espera (${readableDay(input.fromDate)} a ${readableDay(input.toDate)})`,
    });
    return entry;
  },

  async cancel(clinicId: string, entryId: string, actorId: string) {
    const r = await prisma.waitlistEntry.updateMany({ where: { id: entryId, clinicId, status: { in: ["ACTIVE", "OFFERED"] } }, data: { status: "CANCELLED" } });
    if (!r.count) throw new WaitlistError("No encontramos esa inscripción activa.", 404);
    await prisma.waitlistOffer.updateMany({ where: { entryId, status: "PENDING" }, data: { status: "DECLINED", respondedAt: new Date() } });
    await AuditService.record({ clinicId, actorId, module: "agenda", action: "waitlist_cancelled", entityType: "waitlist_entry", entityId: entryId, summary: "Sacó a un paciente de la lista de espera" });
  },

  /** Lista de la sede (con nombres) y el indicador de cupos recuperados de los últimos 30 días. */
  async list(clinicId: string, options: { date?: string } = {}) {
    const entries = await prisma.waitlistEntry.findMany({
      where: {
        clinicId,
        status: { in: ["ACTIVE", "OFFERED"] },
        ...(options.date ? { fromDate: { lte: options.date }, toDate: { gte: options.date } } : {}),
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 200,
    });
    const patientIds = Array.from(new Set(entries.map((e) => e.patientId)));
    const doctorIds = Array.from(new Set(entries.map((e) => e.doctorId).filter((d): d is string => Boolean(d))));
    const [patients, doctors, recovered, team] = await Promise.all([
      prisma.patient.findMany({ where: { id: { in: patientIds }, clinicId }, select: { id: true, firstName: true, lastName: true, phone: true } }),
      prisma.user.findMany({ where: { id: { in: doctorIds } }, select: { id: true, profile: { select: { firstName: true, lastName: true } } } }),
      prisma.waitlistOffer.count({ where: { clinicId, status: "ACCEPTED", respondedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
      entries.some((e) => e.area) ? BookingService.listDoctors(clinicId) : Promise.resolve([]),
    ]);
    const areaName = new Map(team.map((d) => [d.area.key, d.area.name]));
    const pName = new Map(patients.map((p) => [p.id, { name: `${p.firstName} ${p.lastName}`.trim(), phone: p.phone }]));
    const dName = new Map(doctors.map((d) => [d.id, [d.profile?.firstName ?? "", d.profile?.lastName ?? ""].join(" ").trim() || "Profesional"]));
    return {
      recovered30d: recovered,
      items: entries.map((e) => ({
        id: e.id,
        patientId: e.patientId,
        patientName: pName.get(e.patientId)?.name ?? "Paciente",
        patientPhone: pName.get(e.patientId)?.phone ?? null,
        doctorId: e.doctorId,
        doctorName: e.doctorId ? (dName.get(e.doctorId) ?? "Profesional") : e.area && areaName.has(e.area) ? `Cualquiera de ${areaName.get(e.area)}` : "Cualquiera",
        fromDate: e.fromDate,
        toDate: e.toDate,
        timePreference: e.timePreference,
        priority: e.priority,
        notes: e.notes,
        status: e.status,
        source: e.source,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  },

  /** Inscritos que calzan con el cupo, sin otra cita a esa hora y a quienes aún no se les ofreció este cupo. */
  async candidates(slot: FreedSlot, limit: number) {
    const day = chileDateString(slot.startAt);
    const key = slotKeyOf(slot);
    const entries = await prisma.waitlistEntry.findMany({
      where: {
        clinicId: slot.clinicId,
        status: "ACTIVE",
        fromDate: { lte: day },
        toDate: { gte: day },
        OR: [{ doctorId: null }, { doctorId: slot.doctorId }],
        offers: { none: { slotKey: key } },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 50,
    });
    if (!entries.length) return [];
    const { key: area } = await BookingService.areaOfDoctor(slot.doctorId);
    const matching = entries.filter((e) => entryMatches(e, { ...slot, area }));
    if (!matching.length) return [];
    const busy = await prisma.appointment.findMany({
      where: { clinicId: slot.clinicId, patientId: { in: matching.map((e) => e.patientId) }, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt } },
      select: { patientId: true },
    });
    const busyIds = new Set(busy.map((b) => b.patientId));
    const seen = new Set<string>();
    return matching.filter((e) => !busyIds.has(e.patientId) && !seen.has(e.patientId) && seen.add(e.patientId)).slice(0, limit);
  },

  /**
   * Ofrece un cupo liberado al siguiente grupo. No hace nada si el cupo ya se tomó, si hay ofertas vigentes o si el
   * cupo ya no está libre (otra persona lo agendó). Devuelve cuántas ofertas envió.
   */
  async offerSlot(slot: FreedSlot, options: { now?: Date; manualEntryIds?: string[] } = {}) {
    const now = options.now ?? new Date();
    if (slot.startAt <= now) return 0;
    const key = slotKeyOf(slot);
    const [taken, pending] = await Promise.all([
      prisma.waitlistOffer.count({ where: { slotKey: key, status: "ACCEPTED" } }),
      prisma.waitlistOffer.count({ where: { slotKey: key, status: "PENDING", expiresAt: { gt: now } } }),
    ]);
    if (taken || (pending && !options.manualEntryIds)) return 0;
    if (!(await this.slotStillFree(slot))) return 0;

    const settings = await settingsOf(slot.clinicId);
    let group = await this.candidates(slot, settings.groupSize);
    if (options.manualEntryIds) {
      const manual = await prisma.waitlistEntry.findMany({ where: { id: { in: options.manualEntryIds }, clinicId: slot.clinicId, status: { in: ["ACTIVE", "OFFERED"] } } });
      group = manual;
    }
    if (!group.length) return 0;

    const rounds = await prisma.waitlistOffer.aggregate({ where: { slotKey: key }, _max: { round: true } });
    const round = (rounds._max.round ?? 0) + 1;
    // Si el aviso cae en horas de silencio, el plazo corre desde que se envía.
    const sendAt = quietUntil(settings.quietStart, settings.quietEnd, now) ?? now;
    const expiresAt = new Date(Math.min(sendAt.getTime() + settings.offerMinutes * 60_000, slot.startAt.getTime() - 15 * 60_000));
    if (expiresAt <= now) return 0;

    const clinic = await prisma.clinic.findUnique({ where: { id: slot.clinicId }, select: { name: true } });
    let sent = 0;
    for (const entry of group) {
      const token = randomBytes(24).toString("base64url");
      const offer = await prisma.waitlistOffer.create({
        data: { clinicId: slot.clinicId, entryId: entry.id, slotKey: key, doctorId: slot.doctorId, startAt: slot.startAt, endAt: slot.endAt, tokenHash: hash(token), round, expiresAt },
      });
      await prisma.waitlistEntry.update({ where: { id: entry.id }, data: { status: "OFFERED" } });
      const patient = await prisma.patient.findUnique({ where: { id: entry.patientId }, select: { firstName: true } });
      const link = `${publicAppUrl()}/lista-espera/${token}`;
      try {
        await MessagingService.send({
          clinicId: slot.clinicId,
          patientId: entry.patientId,
          channel: "auto",
          template: "oferta_lista_espera",
          variables: [patient?.firstName ?? "", clinic?.name ?? "la clínica", longDate(slot.startAt), formatChile(slot.startAt, "time"), link, formatChile(expiresAt, "time")],
          purpose: "lista_espera",
        });
        sent++;
      } catch {
        // Queda registrado en OutboundMessage; la oferta igual se puede tomar desde la agenda.
      }
      await AuditService.record({
        clinicId: slot.clinicId,
        actorId: null,
        actorName: "Sistema",
        module: "agenda",
        action: "waitlist_offered",
        entityType: "waitlist_offer",
        entityId: offer.id,
        summary: `Ofreció la hora del ${formatChile(slot.startAt, "full")} (ronda ${round})`,
      });
    }
    await publish(slot.clinicId, "appointments");
    return sent || group.length;
  },

  /** El cupo sigue libre para ese profesional (horario, vacaciones, eventos, boxes y citas). */
  async slotStillFree(slot: FreedSlot, db: Parameters<typeof BookingService.computeSlots>[0] = prisma) {
    const clinic = await BookingService.clinicById(slot.clinicId, db as never).catch(() => null);
    if (!clinic) return false;
    const minutes = Math.round((slot.endAt.getTime() - slot.startAt.getTime()) / 60_000);
    const slots = await BookingService.computeSlots(db, clinic, {
      doctorId: slot.doctorId,
      fromDate: chileDateString(slot.startAt),
      days: 1,
      durationMinutes: minutes,
      stepMinutes: 5,
    });
    return slots.some((s) => s.startAt === slot.startAt.toISOString());
  },

  async publicOffer(token: string, now = new Date()) {
    const offer = await prisma.waitlistOffer.findUnique({ where: { tokenHash: hash(token) }, include: { entry: { select: { patientId: true } } } });
    if (!offer) throw new WaitlistError("Este enlace no es válido.", 404);
    const [clinic, patient, doctor, accepted] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: offer.clinicId }, select: { name: true, phone: true, address: true } }),
      prisma.patient.findUnique({ where: { id: offer.entry.patientId }, select: { firstName: true } }),
      prisma.user.findUnique({ where: { id: offer.doctorId }, select: { profile: { select: { firstName: true, lastName: true } } } }),
      prisma.waitlistOffer.findFirst({ where: { slotKey: offer.slotKey, status: "ACCEPTED" }, select: { id: true } }),
    ]);
    const state =
      offer.status === "ACCEPTED"
        ? "accepted"
        : accepted || offer.status === "TAKEN"
          ? "taken"
          : offer.status === "DECLINED"
            ? "declined"
            : offer.status === "EXPIRED" || offer.expiresAt <= now || offer.startAt <= now
              ? "expired"
              : "open";
    return {
      state,
      clinic: { name: clinic?.name ?? "", phone: clinic?.phone ?? null, address: clinic?.address ?? null },
      patientFirstName: patient?.firstName ?? "",
      doctorName: professionalName(doctor),
      startAt: offer.startAt.toISOString(),
      endAt: offer.endAt.toISOString(),
      expiresAt: offer.expiresAt.toISOString(),
    };
  },

  /** El primero que acepta se queda la hora (candado por sede + índice único parcial). */
  async accept(token: string, meta: { ip?: string | null; userAgent?: string | null } = {}, now = new Date()) {
    const offer = await prisma.waitlistOffer.findUnique({ where: { tokenHash: hash(token) }, include: { entry: true } });
    if (!offer) throw new WaitlistError("Este enlace no es válido.", 404);
    if (offer.status === "ACCEPTED") return { appointmentId: offer.appointmentId, startAt: offer.startAt.toISOString(), already: true };
    if (offer.status !== "PENDING" || offer.expiresAt <= now || offer.startAt <= now) {
      throw new WaitlistError(offer.status === "TAKEN" ? "Esta hora ya fue tomada por otra persona." : "Esta oferta ya venció.", 409);
    }
    const slot: FreedSlot = { clinicId: offer.clinicId, doctorId: offer.doctorId, startAt: offer.startAt, endAt: offer.endAt };

    let appointmentId: string;
    try {
      appointmentId = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${offer.clinicId}`}))::text AS locked`;
        const fresh = await tx.waitlistOffer.findUnique({ where: { id: offer.id }, select: { status: true } });
        if (fresh?.status !== "PENDING") throw new WaitlistError("Esta hora ya fue tomada por otra persona.", 409);
        const other = await tx.waitlistOffer.findFirst({ where: { slotKey: offer.slotKey, status: "ACCEPTED" }, select: { id: true } });
        if (other) throw new WaitlistError("Esta hora ya fue tomada por otra persona.", 409);
        if (!(await this.slotStillFree(slot, tx as never))) throw new WaitlistError("Esta hora ya fue tomada por otra persona.", 409);
        const clash = await tx.appointment.findFirst({
          where: { clinicId: offer.clinicId, patientId: offer.entry.patientId, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { lt: offer.endAt }, endAt: { gt: offer.startAt } },
          select: { id: true },
        });
        if (clash) throw new WaitlistError("Ya tienes otra cita a esa hora.", 409);
        const busyBoxes = new Set(
          (
            await tx.appointment.findMany({
              where: { clinicId: offer.clinicId, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { lt: offer.endAt }, endAt: { gt: offer.startAt } },
              select: { boxId: true },
            })
          ).map((a) => a.boxId),
        );
        const box = (await tx.box.findMany({ where: { clinicId: offer.clinicId, isActive: true, NOT: { resource: { is: { status: "MAINTENANCE" } } } }, select: { id: true }, orderBy: { name: "asc" } })).find((b) => !busyBoxes.has(b.id));
        if (!box) throw new WaitlistError("Esta hora ya fue tomada por otra persona.", 409);
        const appt = await tx.appointment.create({
          data: {
            clinicId: offer.clinicId,
            patientId: offer.entry.patientId,
            doctorId: offer.doctorId,
            boxId: box.id,
            startAt: offer.startAt,
            endAt: offer.endAt,
            status: "CONFIRMED",
            confirmedAt: now,
            confirmedVia: "link",
            notes: FROM_WAITLIST,
          },
          select: { id: true },
        });
        await tx.waitlistOffer.update({ where: { id: offer.id }, data: { status: "ACCEPTED", respondedAt: now, appointmentId: appt.id } });
        await tx.waitlistOffer.updateMany({ where: { slotKey: offer.slotKey, status: "PENDING", id: { not: offer.id } }, data: { status: "TAKEN", respondedAt: now } });
        await tx.waitlistEntry.update({ where: { id: offer.entryId }, data: { status: "BOOKED", bookedAppointmentId: appt.id } });
        return appt.id;
      }, SLOT_TRANSACTION);
    } catch (error) {
      // Dos aceptaciones a la vez: el índice único parcial deja pasar solo una.
      if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002") {
        throw new WaitlistError("Esta hora ya fue tomada por otra persona.", 409);
      }
      throw error;
    }

    // Los demás del grupo vuelven a la lista para otros cupos.
    await prisma.waitlistEntry.updateMany({
      where: { status: "OFFERED", offers: { some: { slotKey: offer.slotKey, status: "TAKEN" } }, NOT: { offers: { some: { status: "PENDING" } } } },
      data: { status: "ACTIVE" },
    });
    await AuditService.record({
      clinicId: offer.clinicId,
      actorId: null,
      actorName: "Paciente",
      module: "agenda",
      action: "waitlist_accepted",
      entityType: "appointment",
      entityId: appointmentId,
      summary: `Tomó la hora del ${formatChile(offer.startAt, "full")} desde la lista de espera`,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await publish(offer.clinicId, "appointments", appointmentId);
    return { appointmentId, startAt: offer.startAt.toISOString(), already: false };
  },

  async decline(token: string, now = new Date()) {
    const offer = await prisma.waitlistOffer.findUnique({ where: { tokenHash: hash(token) }, select: { id: true, entryId: true, status: true } });
    if (!offer) throw new WaitlistError("Este enlace no es válido.", 404);
    if (offer.status !== "PENDING") return;
    await prisma.waitlistOffer.update({ where: { id: offer.id }, data: { status: "DECLINED", respondedAt: now } });
    // Sigue en la lista para otros cupos.
    await prisma.waitlistEntry.updateMany({ where: { id: offer.entryId, status: "OFFERED" }, data: { status: "ACTIVE" } });
  },

  /**
   * Cron: vence las ofertas sin respuesta, devuelve a esas personas a la lista, vence las inscripciones cuyo rango
   * ya pasó y ofrece cada cupo sin tomar al grupo siguiente.
   */
  async sweep(now = new Date(), clinicId?: string) {
    const expired = await prisma.waitlistOffer.findMany({
      where: { status: "PENDING", expiresAt: { lte: now }, ...(clinicId ? { clinicId } : {}) },
      select: { id: true, entryId: true, slotKey: true, clinicId: true, doctorId: true, startAt: true, endAt: true },
    });
    if (expired.length) {
      await prisma.waitlistOffer.updateMany({ where: { id: { in: expired.map((o) => o.id) }, status: "PENDING" }, data: { status: "EXPIRED" } });
      await prisma.waitlistEntry.updateMany({ where: { id: { in: expired.map((o) => o.entryId) }, status: "OFFERED" }, data: { status: "ACTIVE" } });
    }
    const today = chileDateString(now);
    const outdated = await prisma.waitlistEntry.updateMany({ where: { status: { in: ["ACTIVE"] }, toDate: { lt: today }, ...(clinicId ? { clinicId } : {}) }, data: { status: "EXPIRED" } });

    let offered = 0;
    const slots = new Map<string, FreedSlot>();
    for (const o of expired) slots.set(o.slotKey, { clinicId: o.clinicId, doctorId: o.doctorId, startAt: o.startAt, endAt: o.endAt });
    for (const slot of Array.from(slots.values())) offered += await this.offerSlot(slot, { now });
    return { expiredOffers: expired.length, expiredEntries: outdated.count, offered };
  },

  /** Gancho al liberarse un cupo. Nunca rompe la acción que lo liberó. */
  async onSlotFreed(slot: FreedSlot) {
    try {
      return await this.offerSlot(slot);
    } catch (error) {
      console.error("[lista-espera]", error instanceof Error ? error.message : error);
      return 0;
    }
  },
};
