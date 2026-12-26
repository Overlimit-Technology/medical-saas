import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { normalizeId } from "@/lib/normalize";
import { formatRun, isValidRun } from "@/lib/run";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import {
  chileClock,
  frequencyLabel,
  isOccurrenceStart,
  isOver,
  nextOccurrences,
  occurrencesBetween,
  type EventFrequency,
  type EventRule,
} from "@/lib/events/recurrence";
import { capitalize, longDateLabel, timeRangeLabel } from "@/lib/events/format";
import { sendEmail } from "@/server/notifications/email";
import { activeCampaigns, campaignIdFor } from "@/server/campaigns/campaignRef";
import type { SessionContext } from "@/server/auth/requireSession";
import { afterResponse } from "@/server/http/afterResponse";

/**
 * Eventos de la clínica (al estilo de los eventos de Discord): terapias grupales, charlas, talleres.
 * Cada evento tiene un link público de inscripción (/e/<slug>) con cupos por fecha, y bloquea la
 * sala y la agenda de quien lo dirige mientras dura.
 */

export class EventError extends Error {
  constructor(
    message: string,
    public code?: "FULL" | "DUPLICATE" | "CLOSED" | "NOT_FOUND"
  ) {
    super(message);
    this.name = "EventError";
  }
}

export type EventInput = {
  location: "CLINIC" | "OTHER";
  boxId?: string | null;
  locationText?: string | null;
  title: string;
  description?: string;
  coverUrl?: string | null;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  frequency: EventFrequency;
  hostId?: string | null;
  capacity?: number | null;
  campaignId?: string | null;
};

export type RegistrationInput = {
  occurrenceAt: string;
  firstName: string;
  lastName: string;
  run: string;
  email?: string | null;
  phone: string;
  communications?: boolean;
  waitlist?: boolean;
  source?: string | null;
};

type Db = Pick<typeof prisma, "clinicEvent">;

const BLOCKING_APPOINTMENTS = ["SCHEDULED", "CONFIRMED"] as const;
const TAKING_SPOT = ["REGISTERED", "ATTENDED"] as const;
const MAX_DURATION_MS = 14 * 86_400_000;
const LEAD_CHANNELS = new Set(["instagram", "whatsapp", "facebook", "tiktok", "email"]);

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;
export const canCreateEvents = (s: SessionContext) => isAdmin(s) || s.role === "DOCTOR";
const canManage = (s: SessionContext, e: { createdById: string; hostId: string | null }) =>
  isAdmin(s) || e.createdById === s.userId || e.hostId === s.userId;
const canManageRegistrations = (s: SessionContext, e: { createdById: string; hostId: string | null }) =>
  canManage(s, e) || s.role === "SECRETARY";

type Person = { email: string; profile: { firstName: string; lastName: string } | null } | null;
const personName = (u: Person) => (u ? `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email : "");

const EVENT_INCLUDE = {
  box: { select: { id: true, name: true } },
  host: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } },
  createdBy: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.ClinicEventInclude;

type EventRow = Prisma.ClinicEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

const ruleOf = (e: { startAt: Date; endAt: Date; frequency: string }): EventRule => ({
  startAt: e.startAt,
  endAt: e.endAt,
  frequency: e.frequency as EventFrequency,
});

export function eventLocationLabel(e: { location: string; box?: { name: string } | null; locationText?: string | null }, clinicName?: string) {
  if (e.location === "CLINIC") return [e.box?.name ?? "En la clínica", clinicName].filter(Boolean).join(" · ");
  return e.locationText?.trim() ?? "";
}

function slugFor(title: string) {
  const base = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${base || "evento"}-${randomBytes(3).toString("hex")}`;
}

function serialize(e: EventRow, session: SessionContext, now: Date, counts?: { taken: number; waitlist: number }) {
  const rule = ruleOf(e);
  const next = e.status === "SCHEDULED" ? nextOccurrences(rule, now, 1)[0] ?? null : null;
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    description: e.description,
    coverUrl: e.coverUrl,
    location: e.location,
    boxId: e.boxId,
    boxName: e.box?.name ?? null,
    locationText: e.locationText,
    locationLabel: eventLocationLabel(e),
    startAt: e.startAt.toISOString(),
    endAt: e.endAt.toISOString(),
    frequency: e.frequency as EventFrequency,
    frequencyLabel: frequencyLabel(e.frequency as EventFrequency, chileDateString(e.startAt)),
    hostId: e.hostId,
    hostName: e.host ? personName(e.host) : null,
    createdById: e.createdById,
    createdByName: personName(e.createdBy),
    capacity: e.capacity,
    campaignId: e.campaignId,
    campaignName: e.campaign?.name ?? null,
    status: e.status,
    next: next ? { startAt: next.startAt.toISOString(), endAt: next.endAt.toISOString() } : null,
    live: Boolean(next && next.startAt <= now && next.endAt > now),
    taken: counts?.taken ?? 0,
    waitlist: counts?.waitlist ?? 0,
    can: { manage: canManage(session, e), registrations: canManageRegistrations(session, e) },
  };
}

export type EventDto = ReturnType<typeof serialize>;

export class EventsService {
  /** Salas, boxes y personas para el formulario de evento. */
  static async options(clinicId: string) {
    const [boxes, members, campaigns] = await Promise.all([
      prisma.box.findMany({ where: { clinicId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.user.findMany({
        where: { status: "ACTIVE", clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
        select: { id: true, email: true, role: true, profile: { select: { firstName: true, lastName: true } } },
      }),
      activeCampaigns(clinicId),
    ]);
    const roleLabel: Record<string, string> = { DOCTOR: "Profesional", ADMIN: "Administración", SECRETARY: "Recepción" };
    return {
      boxes,
      campaigns,
      hosts: members
        .map((m) => ({ id: m.id, name: personName(m), role: roleLabel[m.role] ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name, "es")),
    };
  }

  private static async validate(session: SessionContext, input: EventInput) {
    const startAt = chileLocalToDate(input.startDate, input.startTime);
    const endAt = chileLocalToDate(input.endDate, input.endTime);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) throw new EventError("Revisa la fecha y la hora del evento.");
    if (endAt <= startAt) throw new EventError("El término tiene que ser después del inicio.");
    if (endAt.getTime() - startAt.getTime() > MAX_DURATION_MS) throw new EventError("Un evento puede durar hasta 14 días.");
    if (input.frequency !== "NONE" && endAt.getTime() - startAt.getTime() > 86_400_000) {
      throw new EventError("Un evento que se repite puede durar hasta un día.");
    }

    let boxId: string | null = null;
    let locationText: string | null = null;
    if (input.location === "CLINIC") {
      const box = input.boxId
        ? await prisma.box.findFirst({ where: { id: input.boxId, clinicId: session.clinicId, isActive: true }, select: { id: true } })
        : null;
      if (!box) throw new EventError("Elige la sala o box del evento.");
      boxId = box.id;
    } else {
      locationText = input.locationText?.trim() ?? "";
      if (!locationText) throw new EventError("Escribe dónde es el evento.");
    }

    let hostId: string | null = null;
    if (input.hostId) {
      const host = await prisma.user.findFirst({
        where: { id: input.hostId, status: "ACTIVE", clinicMemberships: { some: { clinicId: session.clinicId, status: "ACTIVE" } } },
        select: { id: true },
      });
      if (!host) throw new EventError("La persona a cargo no está en esta sede.");
      hostId = host.id;
    }

    const coverUrl = input.coverUrl?.trim() || null;
    if (coverUrl && !coverUrl.startsWith("https://res.cloudinary.com/")) throw new EventError("La imagen de portada no es válida.");

    let campaignId: string | null;
    try {
      campaignId = await campaignIdFor(session.clinicId, input.campaignId);
    } catch (error) {
      throw new EventError(error instanceof Error ? error.message : "La campaña no es válida.");
    }

    return {
      title: input.title.trim(),
      description: (input.description ?? "").trim(),
      coverUrl,
      location: input.location,
      boxId,
      locationText,
      startAt,
      endAt,
      frequency: input.frequency,
      hostId,
      capacity: input.capacity ?? null,
      campaignId,
    };
  }

  static async list(session: SessionContext, scope: "upcoming" | "past", now = new Date()) {
    const rows = await prisma.clinicEvent.findMany({
      where: { clinicId: session.clinicId },
      include: EVENT_INCLUDE,
      orderBy: { startAt: "asc" },
    });
    const upcoming = rows.filter((e) => e.status === "SCHEDULED" && !isOver(ruleOf(e), now));
    const chosen = scope === "upcoming" ? upcoming : rows.filter((e) => !upcoming.includes(e));

    const nextStarts = new Map<string, Date>();
    for (const e of chosen) {
      const next = e.status === "SCHEDULED" ? nextOccurrences(ruleOf(e), now, 1)[0] : null;
      if (next) nextStarts.set(e.id, next.startAt);
    }
    const grouped = nextStarts.size
      ? await prisma.clinicEventRegistration.groupBy({
          by: ["eventId", "occurrenceAt", "status"],
          where: { clinicId: session.clinicId, eventId: { in: Array.from(nextStarts.keys()) }, occurrenceAt: { in: Array.from(nextStarts.values()) } },
          _count: { _all: true },
        })
      : [];
    const countsFor = (id: string) => {
      const at = nextStarts.get(id)?.getTime();
      const mine = grouped.filter((g) => g.eventId === id && g.occurrenceAt.getTime() === at);
      return {
        taken: mine.filter((g) => (TAKING_SPOT as readonly string[]).includes(g.status)).reduce((n, g) => n + g._count._all, 0),
        waitlist: mine.filter((g) => g.status === "WAITLIST").reduce((n, g) => n + g._count._all, 0),
      };
    };

    const items = chosen.map((e) => serialize(e, session, now, countsFor(e.id)));
    if (scope === "upcoming") items.sort((a, b) => (a.next?.startAt ?? a.startAt).localeCompare(b.next?.startAt ?? b.startAt));
    else items.sort((a, b) => b.startAt.localeCompare(a.startAt));
    return { items, upcomingCount: upcoming.length };
  }

  static async get(session: SessionContext, id: string, now = new Date()) {
    const e = await prisma.clinicEvent.findFirst({ where: { id, clinicId: session.clinicId }, include: EVENT_INCLUDE });
    if (!e) throw new EventError("No encontramos el evento.", "NOT_FOUND");
    const rule = ruleOf(e);
    const past = occurrencesBetween(rule, new Date(now.getTime() - 120 * 86_400_000), now)
      .filter((o) => o.endAt <= now)
      .slice(-6);
    const upcoming = e.status === "SCHEDULED" ? nextOccurrences(rule, now, 12) : [];
    const registrations = await prisma.clinicEventRegistration.findMany({
      where: { eventId: e.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        occurrenceAt: true,
        status: true,
        firstName: true,
        lastName: true,
        run: true,
        email: true,
        phone: true,
        patientId: true,
        leadId: true,
        source: true,
        createdAt: true,
      },
    });
    const next = upcoming[0];
    const taken = next
      ? registrations.filter((r) => r.occurrenceAt.getTime() === next.startAt.getTime() && (TAKING_SPOT as readonly string[]).includes(r.status)).length
      : 0;
    const waitlist = next ? registrations.filter((r) => r.occurrenceAt.getTime() === next.startAt.getTime() && r.status === "WAITLIST").length : 0;
    return {
      item: serialize(e, session, now, { taken, waitlist }),
      occurrences: [...past, ...upcoming].map((o) => ({ startAt: o.startAt.toISOString(), endAt: o.endAt.toISOString(), past: o.endAt <= now })),
      registrations: registrations.map((r) => ({ ...r, occurrenceAt: r.occurrenceAt.toISOString(), createdAt: r.createdAt.toISOString() })),
    };
  }

  static async create(session: SessionContext, input: EventInput, now = new Date()) {
    if (!canCreateEvents(session)) throw new Error("Acceso denegado: solo administración y profesionales crean eventos.");
    const data = await this.validate(session, input);
    if (data.startAt.getTime() < now.getTime() - 5 * 60_000) throw new EventError("La fecha de inicio ya pasó.");
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await prisma.clinicEvent.create({
          data: { ...data, clinicId: session.clinicId, slug: slugFor(data.title), createdById: session.userId },
          include: EVENT_INCLUDE,
        });
        return serialize(created, session, now);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "P2002" && attempt < 3) continue;
        throw error;
      }
    }
  }

  static async update(session: SessionContext, id: string, input: EventInput, now = new Date()) {
    const current = await prisma.clinicEvent.findFirst({ where: { id, clinicId: session.clinicId }, select: { createdById: true, hostId: true } });
    if (!current) throw new EventError("No encontramos el evento.", "NOT_FOUND");
    if (!canManage(session, current)) throw new Error("Acceso denegado: solo quien creó o dirige el evento lo edita.");
    const data = await this.validate(session, input);
    const updated = await prisma.clinicEvent.update({ where: { id }, data, include: EVENT_INCLUDE });
    return serialize(updated, session, now);
  }

  static async cancel(session: SessionContext, id: string, now = new Date()) {
    const current = await prisma.clinicEvent.findFirst({ where: { id, clinicId: session.clinicId }, select: { createdById: true, hostId: true } });
    if (!current) throw new EventError("No encontramos el evento.", "NOT_FOUND");
    if (!canManage(session, current)) throw new Error("Acceso denegado: solo quien creó o dirige el evento lo cancela.");
    const updated = await prisma.clinicEvent.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: now },
      include: EVENT_INCLUDE,
    });
    return serialize(updated, session, now);
  }

  static async setRegistrationStatus(
    session: SessionContext,
    eventId: string,
    registrationId: string,
    status: "REGISTERED" | "CANCELLED" | "ATTENDED" | "NO_SHOW",
    origin: string
  ) {
    const reg = await prisma.clinicEventRegistration.findFirst({
      where: { id: registrationId, eventId, clinicId: session.clinicId },
      include: { event: { include: EVENT_INCLUDE } },
    });
    if (!reg) throw new EventError("No encontramos la inscripción.", "NOT_FOUND");
    if (!canManageRegistrations(session, reg.event)) throw new Error("Acceso denegado: no puedes cambiar estas inscripciones.");

    const promoted = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`event:${eventId}`}))::text AS locked`;
      if (status === "REGISTERED" && reg.status === "WAITLIST" && reg.event.capacity) {
        const taken = await tx.clinicEventRegistration.count({
          where: { eventId, occurrenceAt: reg.occurrenceAt, status: { in: [...TAKING_SPOT] } },
        });
        if (taken >= reg.event.capacity) throw new EventError("No quedan cupos en esa fecha.", "FULL");
      }
      await tx.clinicEventRegistration.update({ where: { id: reg.id }, data: { status } });

      // Se liberó un cupo: entra la primera persona de la lista de espera.
      const freedSpot = status === "CANCELLED" && (TAKING_SPOT as readonly string[]).includes(reg.status) && reg.occurrenceAt > new Date();
      if (!freedSpot) return null;
      const first = await tx.clinicEventRegistration.findFirst({
        where: { eventId, occurrenceAt: reg.occurrenceAt, status: "WAITLIST" },
        orderBy: { createdAt: "asc" },
      });
      if (!first) return null;
      await tx.clinicEventRegistration.update({ where: { id: first.id }, data: { status: "REGISTERED" } });
      return first;
    });

    if (promoted?.email) {
      const { occurrenceAt, email, firstName } = promoted;
      afterResponse(() => this.sendConfirmation(origin, reg.event, occurrenceAt, email, firstName, "promoted"));
    }
    return { ok: true, promotedName: promoted ? `${promoted.firstName} ${promoted.lastName}` : null };
  }

  /** Choques con citas y otros eventos en la sala o con la persona a cargo (próximas fechas). */
  static async conflicts(session: SessionContext, input: EventInput, excludeEventId?: string) {
    const data = await this.validate(session, input);
    if (!data.boxId && !data.hostId) return { total: 0, items: [] as string[] };
    const rule: EventRule = { startAt: data.startAt, endAt: data.endAt, frequency: data.frequency as EventFrequency };
    const from = data.startAt;
    const to = new Date(from.getTime() + 90 * 86_400_000);
    const dates = occurrencesBetween(rule, from, to, 30);
    if (!dates.length) return { total: 0, items: [] as string[] };

    const rangeEnd = dates[dates.length - 1].endAt;
    const resource: Prisma.AppointmentWhereInput[] = [];
    if (data.boxId) resource.push({ boxId: data.boxId });
    if (data.hostId) resource.push({ doctorId: data.hostId });
    const [appointments, events] = await Promise.all([
      prisma.appointment.findMany({
        where: { clinicId: session.clinicId, status: { in: [...BLOCKING_APPOINTMENTS] }, startAt: { lt: rangeEnd }, endAt: { gt: from }, OR: resource },
        select: { startAt: true, endAt: true, boxId: true, doctorId: true, box: { select: { name: true } } },
      }),
      this.busyIntervals(prisma, session.clinicId, from, rangeEnd, excludeEventId),
    ]);

    const hm = (d: Date) => `${longDateLabel(d)} a las ${chileClock(d)}`;
    const found: string[] = [];
    for (const o of dates) {
      for (const a of appointments) {
        if (a.startAt < o.endAt && a.endAt > o.startAt) {
          found.push(
            a.boxId === data.boxId
              ? `${capitalize(hm(a.startAt))}: ${a.box.name} tiene una cita.`
              : `${capitalize(hm(a.startAt))}: la persona a cargo tiene una cita.`
          );
        }
      }
      for (const ev of events) {
        if (ev.startAt < o.endAt && ev.endAt > o.startAt && ((data.boxId && ev.boxId === data.boxId) || (data.hostId && ev.hostId === data.hostId))) {
          found.push(`${capitalize(hm(ev.startAt))}: se cruza con el evento «${ev.title}».`);
        }
      }
    }
    const unique = Array.from(new Set(found));
    return { total: unique.length, items: unique.slice(0, 5) };
  }

  /**
   * Fechas de eventos que se cruzan con [from, to): ocupan su sala y a la persona a cargo.
   * La usan la agenda, la reserva online y los choques al agendar una cita.
   */
  static async busyIntervals(db: Db, clinicId: string, from: Date, to: Date, excludeEventId?: string) {
    const events = await db.clinicEvent.findMany({
      where: {
        clinicId,
        status: "SCHEDULED",
        startAt: { lt: to },
        OR: [{ frequency: { not: "NONE" } }, { endAt: { gt: from } }],
        ...(excludeEventId ? { id: { not: excludeEventId } } : {}),
      },
      select: { id: true, title: true, boxId: true, hostId: true, startAt: true, endAt: true, frequency: true },
    });
    return events.flatMap((e) =>
      occurrencesBetween(ruleOf(e), from, to, 200).map((o) => ({
        eventId: e.id,
        title: e.title,
        boxId: e.boxId,
        hostId: e.hostId,
        startAt: o.startAt,
        endAt: o.endAt,
      }))
    );
  }

  static async upcomingCount(clinicId: string, now = new Date()) {
    return prisma.clinicEvent.count({
      where: { clinicId, status: "SCHEDULED", OR: [{ frequency: { not: "NONE" } }, { endAt: { gt: now } }] },
    });
  }

  // ---------------------------------------------------------------------------
  // Página pública de inscripción (/e/<slug>)
  // ---------------------------------------------------------------------------

  private static async findPublic(slug: string) {
    const e = await prisma.clinicEvent.findUnique({
      where: { slug },
      include: {
        ...EVENT_INCLUDE,
        clinic: {
          select: { id: true, name: true, city: true, address: true, phone: true, logo: true, isActive: true, settings: { select: { brandColor: true } } },
        },
      },
    });
    if (!e || !e.clinic.isActive) throw new EventError("No encontramos este evento.", "NOT_FOUND");
    return e;
  }

  static async getPublic(slug: string, now = new Date()) {
    const e = await this.findPublic(slug);
    const rule = ruleOf(e);
    const dates = e.status === "SCHEDULED" ? nextOccurrences(rule, now, 8).filter((o) => o.startAt > now) : [];
    const grouped = dates.length
      ? await prisma.clinicEventRegistration.groupBy({
          by: ["occurrenceAt"],
          where: { eventId: e.id, occurrenceAt: { in: dates.map((d) => d.startAt) }, status: { in: [...TAKING_SPOT] } },
          _count: { _all: true },
        })
      : [];
    const clinicPlace = [e.clinic.name, e.clinic.address].filter(Boolean).join(", ");
    return {
      event: {
        title: e.title,
        description: e.description,
        coverUrl: e.coverUrl,
        location: e.location,
        locationLabel: e.location === "CLINIC" ? [e.box?.name, clinicPlace].filter(Boolean).join(" · ") : e.locationText ?? "",
        frequency: e.frequency as EventFrequency,
        frequencyLabel: frequencyLabel(e.frequency as EventFrequency, chileDateString(e.startAt)),
        hostName: e.host ? personName(e.host) : null,
        capacity: e.capacity,
        cancelled: e.status === "CANCELLED",
        over: isOver(rule, now),
      },
      clinic: {
        name: e.clinic.name,
        city: e.clinic.city,
        phone: e.clinic.phone,
        logoUrl: e.clinic.logo && /^https:\/\//.test(e.clinic.logo) ? e.clinic.logo : null,
        brandColor: e.clinic.settings?.brandColor ?? null,
      },
      occurrences: dates.map((d) => {
        const taken = grouped.find((g) => g.occurrenceAt.getTime() === d.startAt.getTime())?._count._all ?? 0;
        return {
          startAt: d.startAt.toISOString(),
          endAt: d.endAt.toISOString(),
          spotsLeft: e.capacity == null ? null : Math.max(0, e.capacity - taken),
          full: e.capacity != null && taken >= e.capacity,
        };
      }),
    };
  }

  static async register(slug: string, input: RegistrationInput, origin: string, now = new Date()) {
    if (!isValidRun(input.run)) throw new EventError("El RUT no es válido. Revisa el número y el dígito verificador.");
    const e = await this.findPublic(slug);
    if (e.status !== "SCHEDULED") throw new EventError("Este evento fue cancelado.", "CLOSED");
    const at = new Date(input.occurrenceAt);
    if (Number.isNaN(at.getTime()) || at <= now || !isOccurrenceStart(ruleOf(e), at)) {
      throw new EventError("Esa fecha ya no está disponible. Elige otra.", "CLOSED");
    }

    const runNormalized = normalizeId(input.run);
    const email = input.email?.trim().toLowerCase() || null;
    const phone = input.phone.trim();
    const source = input.source?.trim().toLowerCase().slice(0, 40) || null;

    const result = await prisma.$transaction(async (tx) => {
      // Candado por evento: dos personas no pueden tomar el último cupo al mismo tiempo.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`event:${e.id}`}))::text AS locked`;

      const existing = await tx.clinicEventRegistration.findUnique({
        where: { eventId_occurrenceAt_runNormalized: { eventId: e.id, occurrenceAt: at, runNormalized } },
        select: { id: true, status: true },
      });
      if (existing && existing.status !== "CANCELLED") {
        throw new EventError(existing.status === "WAITLIST" ? "Ya estás en la lista de espera de esa fecha." : "Ya estás inscrito para esa fecha.", "DUPLICATE");
      }

      const taken = await tx.clinicEventRegistration.count({ where: { eventId: e.id, occurrenceAt: at, status: { in: [...TAKING_SPOT] } } });
      const full = e.capacity != null && taken >= e.capacity;
      if (full && !input.waitlist) throw new EventError("No quedan cupos para esa fecha.", "FULL");
      const status = full ? "WAITLIST" : "REGISTERED";

      // Si ya es paciente de la sede, se vincula (sin tocar su ficha desde un formulario público).
      const patient = await tx.patient.findFirst({ where: { clinicId: e.clinicId, runNormalized, isActive: true }, select: { id: true } });

      // Si no, entra como Interesado (o se reusa el que ya existe con ese teléfono o correo).
      let leadId: string | null = null;
      let newLeadId: string | null = null;
      if (!patient) {
        const when = `${longDateLabel(at, now)} a las ${chileClock(at)}`;
        const known = await tx.crmLead.findFirst({
          where: { clinicId: e.clinicId, archived: false, OR: [{ phone }, ...(email ? [{ email }] : [])] },
          select: { id: true },
        });
        if (known) {
          leadId = known.id;
          await tx.crmLeadNote.create({ data: { leadId: known.id, text: `Se inscribió en «${e.title}» (${when}).` } });
        } else {
          // Primera etapa del embudo principal (CRM fase 1: una sede puede tener varios embudos).
          const column = await tx.leadColumn.findFirst({ where: { clinicId: e.clinicId }, orderBy: [{ pipeline: { isDefault: "desc" } }, { position: "asc" }], select: { id: true, name: true } });
          if (column) {
            const lead = await tx.crmLead.create({
              data: {
                clinicId: e.clinicId,
                columnId: column.id,
                name: `${input.firstName.trim()} ${input.lastName.trim()}`,
                channel: source && LEAD_CHANNELS.has(source) ? source : "website",
                phone,
                email: email ?? "",
                mainNote: `Se inscribió en el evento «${e.title}» (${when}).`,
                tags: [`Evento: ${e.title}`],
                activities: { create: { type: "created", toValue: column.name, userName: "Inscripción a evento" } },
              },
              select: { id: true },
            });
            leadId = lead.id;
            newLeadId = lead.id;
          }
        }
      }

      const data = {
        status,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        run: formatRun(input.run),
        email,
        phone,
        patientId: patient?.id ?? null,
        leadId,
        communicationsConsent: input.communications === true,
        source,
      } as const;
      if (existing) {
        await tx.clinicEventRegistration.update({ where: { id: existing.id }, data });
      } else {
        await tx.clinicEventRegistration.create({
          data: { ...data, eventId: e.id, clinicId: e.clinicId, occurrenceAt: at, runNormalized },
        });
      }
      return { status, newLeadId, newLeadChannel: source && LEAD_CHANNELS.has(source) ? source : "website" };
    });

    if (result.newLeadId) {
      await FlowEngine.emit(e.clinicId, { type: "lead_created", channel: result.newLeadChannel }, result.newLeadId);
    }
    if (email && result.status === "REGISTERED") {
      afterResponse(() => this.sendConfirmation(origin, e, at, email, input.firstName.trim(), "registered"));
    }

    const endAt = new Date(at.getTime() + (e.endAt.getTime() - e.startAt.getTime()));
    return {
      status: result.status,
      startAt: at.toISOString(),
      endAt: endAt.toISOString(),
      title: e.title,
    };
  }

  private static async sendConfirmation(
    origin: string,
    e: EventRow & { clinic?: { name: string } },
    at: Date,
    to: string,
    firstName: string,
    kind: "registered" | "promoted"
  ) {
    try {
      const clinicName = e.clinic?.name ?? (await prisma.clinic.findUnique({ where: { id: e.clinicId }, select: { name: true } }))?.name ?? "la clínica";
      const endAt = new Date(at.getTime() + (e.endAt.getTime() - e.startAt.getTime()));
      const when = `${capitalize(longDateLabel(at))}, de ${timeRangeLabel(at, endAt)}`;
      const place = eventLocationLabel(e, clinicName);
      const link = `${origin}/e/${e.slug}`;
      const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
      const intro =
        kind === "promoted"
          ? `¡Buenas noticias, ${esc(firstName)}! Se liberó un cupo y quedaste inscrito.`
          : `¡Listo, ${esc(firstName)}! Quedaste inscrito.`;
      await sendEmail({
        origin,
        to,
        subject: `${kind === "promoted" ? "Se liberó un cupo" : "Inscripción confirmada"}: ${e.title}`,
        html: `<p>${intro}</p>
<p><strong>${esc(e.title)}</strong><br/>${esc(when)}${place ? `<br/>${esc(place)}` : ""}</p>
<p>Detalles del evento: <a href="${link}">${link}</a></p>
<p>Si no puedes asistir, avísale a ${esc(clinicName)} para liberar tu cupo.</p>`,
      });
    } catch (error) {
      console.error("[events] no se pudo enviar la confirmación", error);
    }
  }
}
