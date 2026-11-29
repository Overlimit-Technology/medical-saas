import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import type { SessionContext } from "@/server/auth/requireSession";
import { EventError } from "@/server/events/EventsService";

/**
 * Campañas de marketing de la sede: agrupan eventos y promociones y miden qué funcionó con lo que ya
 * registra la app (visitas a las páginas públicas, clics en "Reservar hora", inscritos, asistentes,
 * pacientes nuevos y correos enviados), por canal. Sin datos personales en la medición.
 */

export type CampaignInput = {
  name: string;
  goal?: string;
  startsOn?: string | null;
  endsOn?: string | null;
  budget?: number | null;
  eventIds?: string[];
  promotionIds?: string[];
};

export const SOURCE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  email: "Correo",
};
const sourceKey = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const sourceLabel = (key: string) => SOURCE_LABELS[key] ?? (key ? key.charAt(0).toUpperCase() + key.slice(1) : "Directo o sin canal");

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;

type CampaignRow = {
  id: string;
  name: string;
  goal: string;
  startsAt: Date | null;
  endsAt: Date | null;
  budget: number | null;
  archived: boolean;
  createdAt: Date;
  events: { id: string; title: string; slug: string; status: string }[];
  promotions: { id: string; title: string; slug: string; archived: boolean }[];
};

type ItemStats = { views: number; visitors: number; ctaClicks: number; registrations: number; attended: number; newPatients: number; emailsSent: number };
const emptyStats = (): ItemStats => ({ views: 0, visitors: 0, ctaClicks: 0, registrations: 0, attended: 0, newPatients: 0, emailsSent: 0 });

/** Junta las cifras de todas las campañas con pocas consultas agrupadas. */
async function computeStats(clinicId: string, campaigns: CampaignRow[]) {
  const eventIds = campaigns.flatMap((c) => c.events.map((e) => e.id));
  const promoIds = campaigns.flatMap((c) => c.promotions.map((p) => p.id));
  const any = eventIds.length + promoIds.length > 0;
  const itemFilter = [...(eventIds.length ? [{ eventId: { in: eventIds } }] : []), ...(promoIds.length ? [{ promotionId: { in: promoIds } }] : [])];

  const [views, regs, sends] = any
    ? await Promise.all([
        prisma.clinicPageView.groupBy({
          by: ["eventId", "promotionId", "kind", "source", "visitorKey"],
          where: { clinicId, OR: itemFilter },
          _count: { _all: true },
        }),
        eventIds.length
          ? prisma.clinicEventRegistration.findMany({
              where: { eventId: { in: eventIds }, status: { not: "CANCELLED" } },
              select: { eventId: true, status: true, source: true, patientId: true, runNormalized: true },
            })
          : Promise.resolve([] as { eventId: string; status: string; source: string | null; patientId: string | null; runNormalized: string }[]),
        prisma.massSend.groupBy({ by: ["eventId", "promotionId"], where: { clinicId, OR: itemFilter }, _sum: { sentCount: true } }),
      ])
    : [[], [], []];

  // Pacientes nuevos: se inscribieron sin ser pacientes y hoy ya tienen ficha en la sede.
  const outsiders = Array.from(new Set(regs.filter((r) => !r.patientId).map((r) => r.runNormalized)));
  const nowPatients = outsiders.length
    ? new Set(
        (await prisma.patient.findMany({ where: { clinicId, runNormalized: { in: outsiders } }, select: { runNormalized: true } })).map((p) => p.runNormalized)
      )
    : new Set<string>();

  const result = new Map<
    string,
    {
      totals: ItemStats & { costPerNewPatient: number | null };
      items: (ItemStats & { id: string; kind: "event" | "promotion"; title: string; slug: string })[];
      bySource: { key: string; label: string; views: number; registrations: number }[];
    }
  >();

  for (const c of campaigns) {
    const visitors = new Set<string>();
    const newPatientRuns = new Set<string>();
    const sourceMap = new Map<string, { views: number; registrations: number }>();
    const bump = (key: string, field: "views" | "registrations", n: number) => {
      const cur = sourceMap.get(key) ?? { views: 0, registrations: 0 };
      cur[field] += n;
      sourceMap.set(key, cur);
    };

    const items = [
      ...c.events.map((e) => ({ id: e.id, kind: "event" as const, title: e.title, slug: e.slug })),
      ...c.promotions.map((p) => ({ id: p.id, kind: "promotion" as const, title: p.title, slug: p.slug })),
    ].map((item) => {
      const s = emptyStats();
      const itemVisitors = new Set<string>();
      for (const v of views) {
        const mine = item.kind === "event" ? v.eventId === item.id : v.promotionId === item.id;
        if (!mine) continue;
        if (v.kind === "cta") s.ctaClicks += v._count._all;
        else {
          s.views += v._count._all;
          itemVisitors.add(v.visitorKey);
          visitors.add(`${item.id}:${v.visitorKey}`);
          bump(sourceKey(v.source), "views", v._count._all);
        }
      }
      s.visitors = itemVisitors.size;
      if (item.kind === "event") {
        for (const r of regs) {
          if (r.eventId !== item.id) continue;
          s.registrations += 1;
          if (r.status === "ATTENDED") s.attended += 1;
          bump(sourceKey(r.source), "registrations", 1);
          if (!r.patientId && nowPatients.has(r.runNormalized)) newPatientRuns.add(r.runNormalized);
        }
        s.newPatients = new Set(regs.filter((r) => r.eventId === item.id && !r.patientId && nowPatients.has(r.runNormalized)).map((r) => r.runNormalized)).size;
      }
      s.emailsSent = sends
        .filter((x) => (item.kind === "event" ? x.eventId === item.id : x.promotionId === item.id))
        .reduce((n, x) => n + (x._sum.sentCount ?? 0), 0);
      return { ...item, ...s };
    });

    const totals = items.reduce<ItemStats>(
      (acc, i) => ({
        views: acc.views + i.views,
        visitors: 0,
        ctaClicks: acc.ctaClicks + i.ctaClicks,
        registrations: acc.registrations + i.registrations,
        attended: acc.attended + i.attended,
        newPatients: 0,
        emailsSent: acc.emailsSent + i.emailsSent,
      }),
      emptyStats()
    );
    totals.visitors = visitors.size;
    totals.newPatients = newPatientRuns.size;

    result.set(c.id, {
      totals: { ...totals, costPerNewPatient: c.budget && totals.newPatients ? Math.round(c.budget / totals.newPatients) : null },
      items,
      bySource: Array.from(sourceMap.entries())
        .map(([key, v]) => ({ key, label: sourceLabel(key), ...v }))
        .sort((a, b) => b.registrations - a.registrations || b.views - a.views),
    });
  }
  return result;
}

const SELECT = {
  id: true,
  name: true,
  goal: true,
  startsAt: true,
  endsAt: true,
  budget: true,
  archived: true,
  createdAt: true,
  events: { select: { id: true, title: true, slug: true, status: true }, orderBy: { startAt: "desc" as const } },
  promotions: { select: { id: true, title: true, slug: true, archived: true }, orderBy: { createdAt: "desc" as const } },
};

function dto(c: CampaignRow, stats: Awaited<ReturnType<typeof computeStats>> extends Map<string, infer V> ? V : never, session: SessionContext) {
  return {
    id: c.id,
    name: c.name,
    goal: c.goal,
    startsOn: c.startsAt ? chileDateString(c.startsAt) : null,
    endsOn: c.endsAt ? chileDateString(c.endsAt) : null,
    budget: c.budget,
    archived: c.archived,
    createdAt: c.createdAt.toISOString(),
    events: c.events,
    promotions: c.promotions,
    stats: stats.totals,
    items: stats.items,
    bySource: stats.bySource,
    can: { manage: isAdmin(session) },
  };
}

export type CampaignDto = ReturnType<typeof dto>;

function clean(input: CampaignInput) {
  const name = input.name.trim();
  if (!name) throw new EventError("Escribe el nombre de la campaña.");
  const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const startsOn = day(input.startsOn);
  const endsOn = day(input.endsOn);
  if (startsOn && endsOn && endsOn < startsOn) throw new EventError("El término de la campaña tiene que ser después del inicio.");
  const budget = input.budget == null ? null : Math.max(0, Math.round(input.budget));
  return {
    name,
    goal: (input.goal ?? "").trim(),
    startsAt: startsOn ? chileLocalToDate(startsOn, "00:00") : null,
    endsAt: endsOn ? chileLocalToDate(endsOn, "23:59") : null,
    budget,
  };
}

async function link(tx: Prisma.TransactionClient, clinicId: string, campaignId: string, input: CampaignInput) {
  if (input.eventIds !== undefined) {
    await tx.clinicEvent.updateMany({ where: { clinicId, campaignId, id: { notIn: input.eventIds } }, data: { campaignId: null } });
    await tx.clinicEvent.updateMany({ where: { clinicId, id: { in: input.eventIds } }, data: { campaignId } });
  }
  if (input.promotionIds !== undefined) {
    await tx.clinicPromotion.updateMany({ where: { clinicId, campaignId, id: { notIn: input.promotionIds } }, data: { campaignId: null } });
    await tx.clinicPromotion.updateMany({ where: { clinicId, id: { in: input.promotionIds } }, data: { campaignId } });
  }
}

export class CampaignsService {
  static async list(session: SessionContext) {
    const rows = (await prisma.clinicCampaign.findMany({
      where: { clinicId: session.clinicId },
      select: SELECT,
      orderBy: [{ archived: "asc" }, { createdAt: "desc" }],
    })) as CampaignRow[];
    const stats = await computeStats(session.clinicId, rows);
    return rows.map((c) => dto(c, stats.get(c.id)!, session));
  }

  static async get(session: SessionContext, id: string) {
    const row = (await prisma.clinicCampaign.findFirst({ where: { id, clinicId: session.clinicId }, select: SELECT })) as CampaignRow | null;
    if (!row) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    const stats = await computeStats(session.clinicId, [row]);
    return dto(row, stats.get(row.id)!, session);
  }

  static async create(session: SessionContext, input: CampaignInput) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración crea campañas.");
    const data = clean(input);
    const created = await prisma.$transaction(async (tx) => {
      const campaign = await tx.clinicCampaign.create({ data: { ...data, clinicId: session.clinicId, createdById: session.userId }, select: { id: true } });
      await link(tx, session.clinicId, campaign.id, input);
      return campaign;
    });
    return this.get(session, created.id);
  }

  static async update(session: SessionContext, id: string, input: CampaignInput) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración edita campañas.");
    const current = await prisma.clinicCampaign.findFirst({ where: { id, clinicId: session.clinicId }, select: { id: true } });
    if (!current) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    const data = clean(input);
    await prisma.$transaction(async (tx) => {
      await tx.clinicCampaign.update({ where: { id, clinicId: session.clinicId }, data });
      await link(tx, session.clinicId, id, input);
    });
    return this.get(session, id);
  }

  static async setArchived(session: SessionContext, id: string, archived: boolean) {
    if (!isAdmin(session)) throw new Error("Acceso denegado: solo administración archiva campañas.");
    const current = await prisma.clinicCampaign.findFirst({ where: { id, clinicId: session.clinicId }, select: { id: true } });
    if (!current) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    await prisma.clinicCampaign.update({ where: { id }, data: { archived } });
    return this.get(session, id);
  }
}
