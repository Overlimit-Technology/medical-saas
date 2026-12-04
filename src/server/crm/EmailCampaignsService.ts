import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { BUILTIN_LISTS, matchesContact, type ContactDTO, type ContactFilters } from "@/lib/crm/contacts";
import { defaultDesign, designLinks, designSchema, fillVars, renderEmail, renderText, safeUrl, type EmailDesign } from "@/lib/crm/emailDesign";
import { libraryItem } from "@/lib/crm/emailLibrary";
import { clinicVars, designKeys, personVars, samplePersonVars } from "@/server/crm/emailVars";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { ContactsService, type ContactsSession } from "@/server/crm/ContactsService";
import { EventError } from "@/server/events/EventsService";
import { bulkProvider, maxRecipients, pauseMs, sendBulkEmail } from "@/server/mass/bulkMailer";
import { unsubscribeToken } from "@/server/mass/unsubscribe";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";

/**
 * Campañas de correo (D-178), como las de un CRM de marketing: un diseño por bloques, una audiencia
 * (una lista de Contactos y etiquetas), envío ahora o programado, y cifras de entrega, aperturas,
 * clics y bajas. Solo reciben quienes tienen correo y aceptaron comunicaciones; cada correo lleva su
 * enlace de baja. El envío va por lotes (el cron /api/cron/crm-flows sigue los lotes pendientes).
 * Los clics solo redirigen a direcciones que están en el diseño (no es un redirector abierto).
 */

export const audienceSchema = z.object({ list: z.string().max(80).default("builtin:consentimiento"), tags: z.array(z.string().max(40)).max(10).default([]) });
export type Audience = z.infer<typeof audienceSchema>;

const saveSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre de la campaña.").max(100),
  subject: z.string().trim().max(150).default(""),
  preheader: z.string().trim().max(150).default(""),
  design: designSchema,
  audience: audienceSchema,
});

const BATCH = 25;
const isAdmin = (s: { role: string; isSuperAdmin?: boolean }) => s.role === "ADMIN" || s.isSuperAdmin === true;
function requireAdmin(s: SessionContext) {
  if (!isAdmin(s)) throw new EventError("Solo administración puede crear y enviar campañas de correo.");
}
const audit = (event: string, s: { userId: string; clinicId: string }, detail: string) =>
  AuditService.log(event, s.userId, `clinic=${s.clinicId} ${detail}`).catch((e) => console.error("[audit]", e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const envOrigin = () => {
  const url = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

type Row = Prisma.CrmEmailCampaignGetPayload<object>;
function toDto(c: Row) {
  const design = designSchema.safeParse(c.design);
  const audience = audienceSchema.safeParse(c.audience);
  return {
    id: c.id,
    name: c.name,
    status: c.status as "draft" | "scheduled" | "sending" | "sent" | "cancelled",
    subject: c.subject,
    preheader: c.preheader,
    design: design.success ? design.data : defaultDesign(),
    audience: audience.success ? audience.data : audienceSchema.parse({}),
    scheduledAt: c.scheduledAt?.toISOString() ?? null,
    sentAt: c.sentAt?.toISOString() ?? null,
    stats: { recipients: c.recipients, delivered: c.delivered, failed: c.failed, opened: c.opened, clicked: c.clicked, unsubscribed: c.unsubscribed, bounced: c.bounced, complained: c.complained },
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
export type EmailCampaignDto = ReturnType<typeof toDto>;

async function senderSession(clinicId: string, userId: string): Promise<ContactsSession> {
  const m = await prisma.clinicMembership.findFirst({
    where: { userId, clinicId, status: "ACTIVE", clinic: { isActive: true }, user: { status: "ACTIVE" } },
    select: { user: { select: { id: true, role: true, permissions: true, isSuperAdmin: true } } },
  });
  const u = m?.user;
  if (!u || !isAdmin(u) || !hasPermission(u.role, u.permissions, "LEADS", u.isSuperAdmin)) throw new EventError("Quien creó la campaña ya no tiene permiso para enviarla.");
  return { userId: u.id, role: u.role, permissions: u.permissions, isSuperAdmin: u.isSuperAdmin, clinicId };
}

async function clinicContext(clinicId: string) {
  const c = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true, logo: true, settings: { select: { googleReviewUrl: true, massMessagingEnabled: true } } } });
  return { clinicName: c?.name ?? "La clínica", logoUrl: c?.logo ?? null, reviewUrl: c?.settings?.googleReviewUrl ?? null, enabled: Boolean(c?.settings?.massMessagingEnabled) };
}

/** Contactos de la audiencia que pueden recibir: con correo, consentimiento y sin repetir correo. */
async function resolveAudience(s: ContactsSession, audience: Audience) {
  const data = await ContactsService.list(s);
  let filters: ContactFilters = {};
  if (audience.list.startsWith("builtin:")) filters = BUILTIN_LISTS.find((l) => `builtin:${l.id}` === audience.list)?.filters ?? {};
  else if (audience.list.startsWith("saved:")) {
    const saved = data.lists.find((l) => `saved:${l.id}` === audience.list);
    if (!saved) throw new EventError("La lista elegida ya no existe.");
    filters = saved.filters;
  }
  const now = new Date();
  const tags = audience.tags.map((t) => t.toLowerCase());
  // Correos con rebote o reclamo de spam no vuelven a recibir (D-180).
  const suppressed = await prisma.crmEmailSuppression.findMany({ where: { clinicId: s.clinicId }, select: { email: true } });
  const seen = new Set<string>(suppressed.map((x) => x.email));
  const out: ContactDTO[] = [];
  for (const c of data.contacts) {
    if (!matchesContact(c, filters, now)) continue;
    if (tags.length && !c.tags.some((t) => tags.includes(t.toLowerCase()))) continue;
    const email = c.email.trim().toLowerCase();
    if (!email || c.consent !== true || seen.has(email)) continue;
    seen.add(email);
    out.push(c);
  }
  return { contacts: out, lists: data.lists };
}

export class EmailCampaignsService {
  static async list(session: SessionContext) {
    const rows = await prisma.crmEmailCampaign.findMany({ where: { clinicId: session.clinicId }, orderBy: { updatedAt: "desc" }, take: 200 });
    return rows.map(toDto);
  }

  static async get(session: SessionContext, id: string) {
    const c = await prisma.crmEmailCampaign.findFirst({ where: { id, clinicId: session.clinicId } });
    if (!c) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    return toDto(c);
  }

  static async create(session: SessionContext, input: { name?: string; templateId?: string | null; libraryKey?: string | null }) {
    requireAdmin(session);
    let design: EmailDesign = defaultDesign();
    let subject = "";
    if (input.libraryKey) {
      const item = libraryItem(input.libraryKey);
      if (!item) throw new EventError("Ese diseño de la biblioteca no existe.");
      design = item.design();
      subject = item.subject;
      input.name ||= item.name;
    }
    if (input.templateId) {
      const t = await prisma.crmEmailTemplate.findFirst({ where: { id: input.templateId, clinicId: session.clinicId } });
      if (!t) throw new EventError("La plantilla ya no existe.");
      const d = designSchema.safeParse(t.design);
      if (d.success) design = d.data;
      subject = t.subject;
    }
    const c = await prisma.crmEmailCampaign.create({
      data: { clinicId: session.clinicId, name: input.name?.trim().slice(0, 100) || "Campaña sin nombre", subject, design: design as unknown as Prisma.InputJsonValue, audience: audienceSchema.parse({}), createdById: session.userId },
      select: { id: true },
    });
    await audit("crm.email.create", session, `campaign=${c.id}`);
    return c;
  }

  static async save(session: SessionContext, id: string, raw: unknown) {
    requireAdmin(session);
    const input = saveSchema.parse(raw);
    const own = await prisma.crmEmailCampaign.findFirst({ where: { id, clinicId: session.clinicId }, select: { status: true } });
    if (!own) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    if (own.status !== "draft") throw new EventError("Esta campaña ya se programó o envió. Duplícala para editarla.");
    await prisma.crmEmailCampaign.update({
      where: { id },
      data: { name: input.name, subject: input.subject, preheader: input.preheader, design: input.design as unknown as Prisma.InputJsonValue, audience: input.audience },
    });
  }

  static async duplicate(session: SessionContext, id: string) {
    requireAdmin(session);
    const c = await prisma.crmEmailCampaign.findFirst({ where: { id, clinicId: session.clinicId } });
    if (!c) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    return prisma.crmEmailCampaign.create({
      data: { clinicId: c.clinicId, name: `${c.name} (copia)`.slice(0, 100), subject: c.subject, preheader: c.preheader, design: c.design as Prisma.InputJsonValue, audience: c.audience as Prisma.InputJsonValue, createdById: session.userId },
      select: { id: true },
    });
  }

  static async remove(session: SessionContext, id: string) {
    requireAdmin(session);
    const c = await prisma.crmEmailCampaign.findFirst({ where: { id, clinicId: session.clinicId }, select: { status: true } });
    if (!c) throw new EventError("No encontramos la campaña.", "NOT_FOUND");
    if (c.status === "sending") throw new EventError("La campaña se está enviando: cancélala primero.");
    await prisma.crmEmailCampaign.delete({ where: { id } });
  }

  /** Listas disponibles y cuántos recibirían con la audiencia dada. */
  static async audiencePreview(session: SessionContext, raw: unknown) {
    const audience = audienceSchema.parse(raw ?? {});
    const s: ContactsSession = { userId: session.userId, role: session.role, permissions: session.permissions, isSuperAdmin: session.isSuperAdmin, clinicId: session.clinicId };
    const { contacts, lists } = await resolveAudience(s, audience);
    return {
      count: contacts.length,
      lists: [...BUILTIN_LISTS.map((l) => ({ id: `builtin:${l.id}`, name: l.name })), ...lists.map((l) => ({ id: `saved:${l.id}`, name: l.name }))],
    };
  }

  private static assertReady(c: EmailCampaignDto) {
    if (!c.subject.trim()) throw new EventError("Escribe el asunto del correo.");
    if (!c.design.blocks.length) throw new EventError("El correo no tiene contenido.");
  }

  /** Envía ahora (`at` vacío) o programa. Congela la lista de destinatarios al empezar a enviar. */
  static async send(session: SessionContext, id: string, input: { at?: string | null }, origin: string) {
    requireAdmin(session);
    const c = await this.get(session, id);
    if (c.status !== "draft") throw new EventError("Esta campaña ya se programó o envió.");
    this.assertReady(c);
    const ctx = await clinicContext(session.clinicId);
    if (!ctx.enabled) throw new EventError("Los envíos de correo están desactivados en Configuración de la sede.");
    if (input.at) {
      const at = new Date(input.at);
      if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new EventError("Elige una fecha y hora futura.");
      await prisma.crmEmailCampaign.update({ where: { id }, data: { status: "scheduled", scheduledAt: at, origin } });
      await audit("crm.email.schedule", session, `campaign=${id}`);
      return { status: "scheduled" as const };
    }
    const count = await this.materialize(id, session.clinicId, session.userId, c.audience, origin);
    await audit("crm.email.send", session, `campaign=${id} recipients=${count}`);
    await this.processBatch(id);
    return { status: "sending" as const, recipients: count };
  }

  /** Programada → borrador (antes de que empiece). */
  static async cancel(session: SessionContext, id: string) {
    requireAdmin(session);
    const r = await prisma.crmEmailCampaign.updateMany({ where: { id, clinicId: session.clinicId, status: "scheduled" }, data: { status: "draft", scheduledAt: null } });
    if (r.count) return;
    // En envío: los que faltan no salen.
    const s = await prisma.crmEmailCampaign.updateMany({ where: { id, clinicId: session.clinicId, status: "sending" }, data: { status: "cancelled" } });
    if (!s.count) throw new EventError("Solo se puede cancelar una campaña programada o en envío.");
  }

  private static async materialize(id: string, clinicId: string, userId: string, audience: Audience, origin: string) {
    const s = await senderSession(clinicId, userId);
    const { contacts } = await resolveAudience(s, audience);
    if (!contacts.length) throw new EventError("Nadie de la audiencia tiene correo y consentimiento vigente.");
    const max = maxRecipients(bulkProvider());
    if (contacts.length > max) throw new EventError(`La audiencia tiene ${contacts.length} personas; el proveedor de correo permite ${max} por campaña.`);
    await prisma.$transaction([
      prisma.crmEmailRecipient.createMany({
        data: contacts.map((c) => ({
          campaignId: id,
          kind: c.kind,
          refId: (c.kind === "patient" ? c.patientId : c.leadId) ?? "",
          email: c.email.trim().toLowerCase(),
          name: c.name,
          token: randomBytes(18).toString("base64url"),
        })),
        skipDuplicates: true,
      }),
      prisma.crmEmailCampaign.update({ where: { id }, data: { status: "sending", recipients: contacts.length, sentAt: new Date(), origin } }),
    ]);
    return contacts.length;
  }

  /** Envía el siguiente lote. Revisa el consentimiento de cada persona justo antes de enviarle. */
  static async processBatch(id: string) {
    const c = await prisma.crmEmailCampaign.findUnique({ where: { id } });
    if (!c || c.status !== "sending") return 0;
    const design = designSchema.safeParse(c.design);
    const origin = c.origin || envOrigin();
    if (!design.success || !origin) {
      await prisma.crmEmailCampaign.update({ where: { id }, data: { status: "cancelled" } });
      return 0;
    }
    const ctx = await clinicContext(c.clinicId);
    const provider = bulkProvider();
    const queue = await prisma.crmEmailRecipient.findMany({ where: { campaignId: id, status: "queued" }, take: BATCH });
    // Variables: las de la sede una vez por lote; las de cada persona, al enviarle.
    const keys = designKeys(design.data, c.subject, c.preheader);
    const baseVars = await clinicVars(c.clinicId, keys);
    let sent = 0;
    let failed = 0;
    for (const r of queue) {
      const consent =
        r.kind === "patient"
          ? (await prisma.patient.findFirst({ where: { id: r.refId, clinicId: c.clinicId }, select: { communicationsConsent: true } }))?.communicationsConsent
          : (await prisma.crmLead.findFirst({ where: { id: r.refId, clinicId: c.clinicId }, select: { communicationsConsent: true } }))?.communicationsConsent;
      const blocked = await prisma.crmEmailSuppression.findUnique({ where: { clinicId_email: { clinicId: c.clinicId, email: r.email } }, select: { reason: true } });
      if (consent !== true || blocked) {
        await prisma.crmEmailRecipient.update({ where: { id: r.id }, data: { status: "failed", error: blocked ? `Correo suprimido (${blocked.reason === "bounce" ? "rebote" : "reclamo"}).` : "Ya no acepta comunicaciones." } });
        failed += 1;
        continue;
      }
      const unsub = `${origin}/baja/${unsubscribeToken(r.kind === "lead" ? `lead${r.refId}` : r.refId)}?r=${r.token}`;
      const recipientVars = { ...baseVars, ...(await personVars(c.clinicId, { kind: r.kind === "patient" ? "patient" : "lead", refId: r.refId, email: r.email }, keys)) };
      const rctx = {
        clinicName: ctx.clinicName,
        logoUrl: ctx.logoUrl,
        reviewUrl: ctx.reviewUrl,
        name: r.name,
        vars: recipientVars,
        preheader: fillVars(c.preheader, { name: r.name, clinicName: ctx.clinicName, vars: recipientVars }),
        unsubscribeUrl: unsub,
        openPixelUrl: `${origin}/api/public/email/o/${r.token}`,
        track: (u: string) => `${origin}/api/public/email/c/${r.token}?u=${encodeURIComponent(u)}`,
      };
      try {
        await sendBulkEmail({
          provider,
          to: r.email,
          subject: fillVars(c.subject, { name: r.name, clinicName: ctx.clinicName, vars: recipientVars }),
          html: renderEmail(design.data, rctx),
          text: renderText(design.data, rctx),
          fromName: ctx.clinicName,
          unsubscribeUrl: unsub,
        });
        await prisma.crmEmailRecipient.update({ where: { id: r.id }, data: { status: "sent", sentAt: new Date() } });
        sent += 1;
      } catch (error) {
        await prisma.crmEmailRecipient.update({ where: { id: r.id }, data: { status: "failed", error: error instanceof Error ? error.message.slice(0, 200) : "Error al enviar" } });
        failed += 1;
      }
      await sleep(pauseMs(provider));
    }
    const left = await prisma.crmEmailRecipient.count({ where: { campaignId: id, status: "queued" } });
    await prisma.crmEmailCampaign.update({ where: { id }, data: { delivered: { increment: sent }, failed: { increment: failed }, ...(left ? {} : { status: "sent" }) } });
    return sent;
  }

  /** Cron: inicia las programadas que vencieron y sigue las que están enviándose. */
  static async processDue() {
    const now = new Date();
    const due = await prisma.crmEmailCampaign.findMany({ where: { status: "scheduled", scheduledAt: { lte: now } }, take: 5 });
    for (const c of due) {
      const claim = await prisma.crmEmailCampaign.updateMany({ where: { id: c.id, status: "scheduled" }, data: { status: "starting" } });
      if (!claim.count) continue;
      try {
        const audience = audienceSchema.parse(c.audience ?? {});
        await this.materialize(c.id, c.clinicId, c.createdById, audience, c.origin || envOrigin() || "");
      } catch (error) {
        console.error("[email] no se pudo iniciar la campaña programada", c.id, error);
        await prisma.crmEmailCampaign.update({ where: { id: c.id }, data: { status: "cancelled" } });
      }
    }
    const sending = await prisma.crmEmailCampaign.findMany({ where: { status: "sending" }, select: { id: true }, take: 5 });
    let sent = 0;
    for (const c of sending) sent += await this.processBatch(c.id);
    return { started: due.length, sent };
  }

  /** Prueba: el correo a la casilla de quien la pide, sin seguimiento ni lista. */
  static async sendTest(session: SessionContext, id: string, origin: string) {
    requireAdmin(session);
    const c = await this.get(session, id);
    this.assertReady(c);
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, profile: { select: { firstName: true } } } });
    if (!user?.email) throw new EventError("Tu cuenta no tiene correo.");
    const ctx = await clinicContext(session.clinicId);
    // La prueba usa tu nombre y datos de ejemplo para la cita (tú no eres paciente).
    const vars = { ...samplePersonVars(), correo: user.email, ...(await clinicVars(session.clinicId, designKeys(c.design, c.subject, c.preheader))) };
    const name = user.profile?.firstName ?? "";
    const rctx = { clinicName: ctx.clinicName, logoUrl: ctx.logoUrl, reviewUrl: ctx.reviewUrl, name, vars, preheader: fillVars(c.preheader, { name, clinicName: ctx.clinicName, vars }), unsubscribeUrl: `${origin}/baja/prueba` };
    await sendBulkEmail({ provider: bulkProvider(), to: user.email, subject: `[Prueba] ${fillVars(c.subject, { name, clinicName: ctx.clinicName, vars })}`, html: renderEmail(c.design, rctx), text: renderText(c.design, rctx), fromName: ctx.clinicName, unsubscribeUrl: rctx.unsubscribeUrl });
    return { to: user.email };
  }

  // ─── Seguimiento (público) ─────────────────────────────────────────────────
  static async trackOpen(token: string) {
    const r = await prisma.crmEmailRecipient.findUnique({ where: { token }, select: { id: true, campaignId: true, openedAt: true, kind: true, refId: true, campaign: { select: { clinicId: true } } } });
    if (!r || r.openedAt) return;
    const first = await prisma.crmEmailRecipient.updateMany({ where: { id: r.id, openedAt: null }, data: { openedAt: new Date() } });
    if (!first.count) return;
    await prisma.crmEmailCampaign.update({ where: { id: r.campaignId }, data: { opened: { increment: 1 } } });
    if (r.kind === "lead") await FlowEngine.emit(r.campaign.clinicId, { type: "email_engaged", event: "opened", campaignId: r.campaignId }, r.refId);
  }

  /** Devuelve a dónde redirigir, solo si la dirección está en el diseño de esa campaña. */
  static async trackClick(token: string, url: string): Promise<string | null> {
    const r = await prisma.crmEmailRecipient.findUnique({ where: { token }, select: { id: true, kind: true, refId: true, clickedAt: true, openedAt: true, campaign: { select: { id: true, design: true, clinicId: true } } } });
    const target = safeUrl(url);
    if (!r || !target) return null;
    const design = designSchema.safeParse(r.campaign.design);
    const ctx = await clinicContext(r.campaign.clinicId);
    if (!design.success || !designLinks(design.data, ctx.reviewUrl).has(target)) return null;
    if (!r.clickedAt) {
      const first = await prisma.crmEmailRecipient.updateMany({ where: { id: r.id, clickedAt: null }, data: { clickedAt: new Date(), ...(r.openedAt ? {} : { openedAt: new Date() }) } });
      if (first.count) {
        await prisma.crmEmailCampaign.update({ where: { id: r.campaign.id }, data: { clicked: { increment: 1 }, ...(r.openedAt ? {} : { opened: { increment: 1 } }) } });
        if (r.kind === "lead") void FlowEngine.emit(r.campaign.clinicId, { type: "email_engaged", event: "clicked", campaignId: r.campaign.id }, r.refId);
      }
    }
    return target;
  }

  /** Baja desde un correo de campaña: se cuenta una vez por destinatario. */
  static async trackUnsubscribe(token: string) {
    const r = await prisma.crmEmailRecipient.updateMany({ where: { token, status: "sent" }, data: { status: "unsubscribed" } });
    if (!r.count) return;
    const rec = await prisma.crmEmailRecipient.findUnique({ where: { token }, select: { campaignId: true } });
    if (rec) await prisma.crmEmailCampaign.update({ where: { id: rec.campaignId }, data: { unsubscribed: { increment: 1 } } });
  }

  // ─── Plantillas ────────────────────────────────────────────────────────────
  static async templates(session: SessionContext) {
    const rows = await prisma.crmEmailTemplate.findMany({ where: { clinicId: session.clinicId }, orderBy: { updatedAt: "desc" } });
    return rows.map((t) => {
      const d = designSchema.safeParse(t.design);
      return { id: t.id, name: t.name, subject: t.subject, design: d.success ? d.data : defaultDesign(), updatedAt: t.updatedAt.toISOString() };
    });
  }

  static async saveTemplate(session: SessionContext, input: { name: string; subject?: string; design: unknown }) {
    requireAdmin(session);
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new EventError("Escribe el nombre de la plantilla.");
    const design = designSchema.parse(input.design);
    return prisma.crmEmailTemplate.create({ data: { clinicId: session.clinicId, name, subject: (input.subject ?? "").slice(0, 150), design: design as unknown as Prisma.InputJsonValue, createdById: session.userId }, select: { id: true } });
  }

  static async deleteTemplate(session: SessionContext, id: string) {
    requireAdmin(session);
    const r = await prisma.crmEmailTemplate.deleteMany({ where: { id, clinicId: session.clinicId } });
    if (!r.count) throw new EventError("No encontramos la plantilla.", "NOT_FOUND");
  }

  /** Bajas: quienes dijeron que no a las comunicaciones y los correos con rebote o reclamo de spam. */
  static async suppressions(session: SessionContext) {
    const s: ContactsSession = { userId: session.userId, role: session.role, permissions: session.permissions, isSuperAdmin: session.isSuperAdmin, clinicId: session.clinicId };
    const [data, rows] = await Promise.all([ContactsService.list(s), prisma.crmEmailSuppression.findMany({ where: { clinicId: session.clinicId }, orderBy: { createdAt: "desc" } })]);
    const byEmail = new Map(data.contacts.filter((c) => c.email).map((c) => [c.email.trim().toLowerCase(), c]));
    return [
      ...data.contacts.filter((c) => c.consent === false).map((c) => ({ key: c.key, name: c.name, email: c.email, kind: c.kind, reason: "unsubscribe" as const, at: c.consentAt })),
      ...rows.map((r) => ({ key: `sup:${r.id}`, name: byEmail.get(r.email)?.name ?? r.email, email: r.email, kind: byEmail.get(r.email)?.kind ?? "lead", reason: r.reason as "bounce" | "complaint", at: r.createdAt.toISOString() })),
    ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  }

  /** Aviso del proveedor de correo (rebote o reclamo): se suprime el correo y se cuenta en sus campañas recientes. */
  static async providerEvent(kind: "bounce" | "complaint", rawEmail: string, detail?: string) {
    const email = rawEmail.trim().toLowerCase();
    if (!email) return 0;
    const since = new Date(Date.now() - 14 * 86_400_000);
    const recipients = await prisma.crmEmailRecipient.findMany({
      where: { email, status: { in: ["sent", "unsubscribed"] }, sentAt: { gte: since } },
      select: { id: true, campaignId: true, error: true, campaign: { select: { clinicId: true } } },
    });
    for (const r of recipients) {
      await prisma.crmEmailSuppression.upsert({
        where: { clinicId_email: { clinicId: r.campaign.clinicId, email } },
        create: { clinicId: r.campaign.clinicId, email, reason: kind, detail: detail?.slice(0, 200) ?? null },
        update: kind === "complaint" ? { reason: kind, detail: detail?.slice(0, 200) ?? null } : {},
      });
      const marker = kind === "bounce" ? "rebote" : "reclamo";
      if (r.error?.includes(marker)) continue;
      await prisma.crmEmailRecipient.update({ where: { id: r.id }, data: { error: `${r.error ? `${r.error} · ` : ""}${marker}` } });
      await prisma.crmEmailCampaign.update({ where: { id: r.campaignId }, data: kind === "bounce" ? { bounced: { increment: 1 } } : { complained: { increment: 1 } } });
    }
    return recipients.length;
  }
}
