import { prisma } from "@/lib/prisma";
import { chileLocalToDate, chileDateString } from "@/lib/chileTime";
import { campaignInput, effectiveStatus, type CampaignRow } from "@/lib/crm/campaigns";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { EventError } from "@/server/events/EventsService";

/**
 * Campañas del CRM: plan y resultados de cada campaña (WhatsApp, correo, Meta Ads, Google Ads).
 * El listado junta estos registros con las difusiones de correo que ya existen (CrmEmailCampaign),
 * que se siguen editando en su propio editor; aquí solo se muestran con su estado y cifras.
 * Todo queda en el historial de actividades (módulo campañas).
 */

type Record = Awaited<ReturnType<typeof prisma.crmCampaign.findFirstOrThrow>>;

const day = (d: Date | null) => (d ? chileDateString(d) : null);
const toDate = (v: string | null | undefined) => (v ? chileLocalToDate(v, "00:00") : null);

function row(c: Record, now: Date): CampaignRow {
  return {
    id: c.id,
    source: "plan",
    name: c.name,
    objective: c.objective as CampaignRow["objective"],
    channel: c.channel as CampaignRow["channel"],
    segment: c.segment,
    status: effectiveStatus(c.status, c.startsAt, c.endsAt, now),
    startsAt: day(c.startsAt),
    endsAt: day(c.endsAt),
    message: c.message,
    imageUrl: c.imageUrl,
    ctaLabel: c.ctaLabel,
    ctaUrl: c.ctaUrl,
    budget: c.budget,
    spent: c.spent,
    sent: c.sent,
    opened: c.opened,
    replies: c.replies,
    appointments: c.appointments,
    impressions: c.impressions,
    clicks: c.clicks,
    leads: c.leads,
    notes: c.notes,
    updatedAt: c.updatedAt.toISOString(),
  };
}

const EMAIL_STATUS: { [k: string]: CampaignRow["status"] } = { draft: "draft", scheduled: "scheduled", sending: "active", sent: "finished", cancelled: "finished" };

function data(input: ReturnType<typeof campaignInput.parse>) {
  return {
    ...input,
    startsAt: toDate(input.startsAt),
    // El término cuenta el día completo (hasta las 23:59, hora de Chile).
    endsAt: input.endsAt ? chileLocalToDate(input.endsAt, "23:59") : null,
    imageUrl: input.imageUrl || null,
    ctaLabel: input.ctaLabel || null,
    ctaUrl: input.ctaUrl || null,
    budget: input.budget ?? null,
    spent: input.spent ?? null,
  };
}

async function own(session: SessionContext, id: string) {
  const c = await prisma.crmCampaign.findFirst({ where: { id, clinicId: session.clinicId } });
  if (!c) throw new EventError("La campaña no existe o es de otra sede.", "NOT_FOUND");
  return c;
}

function audit(session: SessionContext, action: "campaign_created" | "campaign_changed" | "campaign_deleted", c: { id: string; name: string }, summary: string, req?: Request) {
  return AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "campanas", action, entityType: "campaign", entityId: c.id, summary }, req);
}

export class CrmCampaignsService {
  static async list(session: SessionContext): Promise<CampaignRow[]> {
    const now = new Date();
    const [plans, emails] = await Promise.all([
      prisma.crmCampaign.findMany({ where: { clinicId: session.clinicId }, orderBy: { updatedAt: "desc" }, take: 500 }),
      prisma.crmEmailCampaign.findMany({
        where: { clinicId: session.clinicId },
        orderBy: { updatedAt: "desc" },
        take: 200,
        select: { id: true, name: true, status: true, subject: true, scheduledAt: true, sentAt: true, recipients: true, opened: true, updatedAt: true },
      }),
    ]);
    const mail: CampaignRow[] = emails.map((e) => ({
      id: e.id,
      source: "email",
      name: e.name,
      objective: null,
      channel: "email",
      segment: "",
      status: EMAIL_STATUS[e.status] ?? "draft",
      startsAt: day(e.sentAt ?? e.scheduledAt),
      endsAt: null,
      message: e.subject,
      imageUrl: null,
      ctaLabel: null,
      ctaUrl: null,
      budget: null,
      spent: null,
      sent: e.recipients,
      opened: e.opened,
      // Las difusiones de correo no registran respuestas ni citas.
      replies: null,
      appointments: null,
      impressions: 0,
      clicks: 0,
      leads: 0,
      notes: "",
      updatedAt: e.updatedAt.toISOString(),
    }));
    return [...plans.map((p) => row(p, now)), ...mail].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  static async create(session: SessionContext, raw: unknown, req?: Request) {
    const input = campaignInput.parse(raw);
    const c = await prisma.crmCampaign.create({ data: { ...data(input), clinicId: session.clinicId, createdById: session.userId } });
    await audit(session, "campaign_created", c, `Creó la campaña «${c.name}»`, req);
    return row(c, new Date());
  }

  static async update(session: SessionContext, id: string, raw: unknown, req?: Request) {
    await own(session, id);
    const input = campaignInput.parse(raw);
    const c = await prisma.crmCampaign.update({ where: { id }, data: data(input) });
    await audit(session, "campaign_changed", c, `Editó la campaña «${c.name}»`, req);
    return row(c, new Date());
  }

  /** Copia como borrador, sin fechas ni resultados. */
  static async duplicate(session: SessionContext, id: string, req?: Request) {
    const src = await own(session, id);
    const c = await prisma.crmCampaign.create({
      data: {
        clinicId: session.clinicId,
        createdById: session.userId,
        name: `${src.name} (copia)`.slice(0, 120),
        objective: src.objective,
        channel: src.channel,
        segment: src.segment,
        message: src.message,
        imageUrl: src.imageUrl,
        ctaLabel: src.ctaLabel,
        ctaUrl: src.ctaUrl,
        budget: src.budget,
        notes: src.notes,
      },
    });
    await audit(session, "campaign_created", c, `Duplicó la campaña «${src.name}»`, req);
    return row(c, new Date());
  }

  static async remove(session: SessionContext, id: string, req?: Request) {
    const c = await own(session, id);
    await prisma.crmCampaign.delete({ where: { id } });
    await audit(session, "campaign_deleted", c, `Eliminó la campaña «${c.name}»`, req);
  }
}
