import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { consentFromDisclaimers, mapLeadFields, parseFieldData, parseFieldMap, sameContact, type FieldTarget, type MappedLead } from "@/lib/crm/leadAds";
import { fetchLeadgenLead, listLeadgenForms, type GraphLead } from "@/server/chat-meta/metaGraph";
import { readConnectionToken } from "@/server/chat-meta/metaConnections";
import type { MetaLeadgenEvent } from "@/server/chat-meta/metaWebhook";
import { activeConsent } from "@/server/consent/ConsentService";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { toE164 } from "@/lib/phone";

/**
 * 2.7 · Lead Ads de Meta.
 * El webhook `leadgen` solo trae ids: el lead se pide a Graph con el token de la pagina, se guarda una sola vez por
 * leadgen_id y se une a un contacto existente si coincide el telefono (+56) o el correo.
 */
export type LeadFormConfig = { columnId: string | null; ownerUserId: string | null; fieldMap: Record<string, FieldTarget>; name: string; active: boolean };
export type ExistingLead = { id: string; phone: string; email: string };

/** Lo que el servicio necesita de la base: se cambia por uno en memoria en los tests. */
export interface LeadAdsStore {
  pageConnection(pageId: string): Promise<{ clinicId: string; token: string } | null>;
  /** true si es la primera vez que se ve este leadgen_id (lo reserva). */
  claim(leadgenId: string, clinicId: string, pageId: string, formId: string | null): Promise<boolean>;
  finish(leadgenId: string, outcome: "created" | "merged" | "failed", leadId: string | null, error?: string): Promise<void>;
  formConfig(clinicId: string, formId: string | null): Promise<LeadFormConfig | null>;
  findContacts(clinicId: string, phone: string, email: string): Promise<ExistingLead[]>;
  createLead(input: CreateLeadInput): Promise<string>;
  mergeLead(leadId: string, input: { email: string; note: string; consent: boolean; meta: MetaIds }): Promise<void>;
  recordConsent(input: { clinicId: string; leadId: string; accepted: boolean }): Promise<void>;
  emit(clinicId: string, leadId: string, formId: string | null, created: boolean): Promise<void>;
}

export type MetaIds = { metaLeadId: string; metaFormId: string | null; metaAdId: string | null; metaCampaignId: string | null; metaAdsetId: string | null };
export type CreateLeadInput = { clinicId: string; columnId: string | null; ownerUserId: string | null; lead: MappedLead; note: string; consent: boolean; meta: MetaIds; formName: string };

export type LeadgenOutcome = { leadgenId: string; outcome: "created" | "merged" | "duplicate" | "ignored" | "failed"; leadId?: string; error?: string };

export function noteFor(formName: string, lead: MappedLead, campaignHint: string | null) {
  const lines = [`Llegó desde el formulario de Meta «${formName}»${campaignHint ? ` (anuncio ${campaignHint})` : ""}.`];
  for (const n of lead.notes) lines.push(`${n.label}: ${n.value}`);
  return lines.join("\n");
}

export async function ingestLeadgen(event: MetaLeadgenEvent, store: LeadAdsStore, fetchLead: (id: string, token: string) => Promise<GraphLead> = fetchLeadgenLead): Promise<LeadgenOutcome> {
  const page = await store.pageConnection(event.pageId);
  if (!page) return { leadgenId: event.leadgenId, outcome: "ignored" };
  if (!(await store.claim(event.leadgenId, page.clinicId, event.pageId, event.formId))) return { leadgenId: event.leadgenId, outcome: "duplicate" };
  try {
    const raw = await fetchLead(event.leadgenId, page.token);
    const formId = raw.form_id ?? event.formId;
    const config = await store.formConfig(page.clinicId, formId);
    if (config && !config.active) {
      await store.finish(event.leadgenId, "failed", null, "Formulario desactivado en Configuración › Formularios de anuncios.");
      return { leadgenId: event.leadgenId, outcome: "ignored" };
    }
    const lead = mapLeadFields(parseFieldData(raw.field_data), config?.fieldMap ?? {});
    const consent = consentFromDisclaimers(raw.custom_disclaimer_responses);
    const meta: MetaIds = {
      metaLeadId: event.leadgenId,
      metaFormId: formId ?? null,
      metaAdId: raw.ad_id ?? event.adId,
      metaCampaignId: raw.campaign_id ?? null,
      metaAdsetId: raw.adset_id ?? event.adgroupId,
    };
    const formName = config?.name || "Lead Ads";
    const note = noteFor(formName, lead, meta.metaAdId);

    const candidates = lead.phone || lead.email ? await store.findContacts(page.clinicId, lead.phone, lead.email) : [];
    const known = candidates.find((c) => sameContact(c, lead));
    let leadId: string;
    if (known) {
      await store.mergeLead(known.id, { email: lead.email, note: `Se unió a este contacto (mismo teléfono o correo).\n${note}`, consent, meta });
      leadId = known.id;
    } else {
      leadId = await store.createLead({ clinicId: page.clinicId, columnId: config?.columnId ?? null, ownerUserId: config?.ownerUserId ?? null, lead, note, consent, meta, formName });
    }
    await store.recordConsent({ clinicId: page.clinicId, leadId, accepted: consent });
    await store.finish(event.leadgenId, known ? "merged" : "created", leadId);
    await store.emit(page.clinicId, leadId, formId ?? null, !known);
    return { leadgenId: event.leadgenId, outcome: known ? "merged" : "created", leadId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.finish(event.leadgenId, "failed", null, message.slice(0, 300)).catch(() => undefined);
    return { leadgenId: event.leadgenId, outcome: "failed", error: message };
  }
}

// ─── Implementacion con Prisma ─────────────────────────────────────────────

const phoneVariants = (phone: string) => {
  const e164 = toE164(phone);
  const digits = phone.replace(/\D/g, "");
  return Array.from(new Set([phone, e164 ?? "", digits, digits.slice(-9)].filter((v) => v.length >= 8)));
};

export const prismaLeadAdsStore: LeadAdsStore = {
  async pageConnection(pageId) {
    const row = await prisma.metaConnection.findFirst({ where: { pageId, status: "CONNECTED" }, select: { clinicId: true, accessTokenEnc: true } });
    if (!row) return null;
    const token = readConnectionToken(row);
    return token.ok ? { clinicId: row.clinicId, token: token.token } : null;
  },
  async claim(leadgenId, clinicId, pageId, formId) {
    try {
      await prisma.metaLeadIntake.create({ data: { leadgenId, clinicId, pageId, formId, outcome: "pending" } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // Un intento anterior fallo (por ejemplo, Graph no respondio): se permite reintentar.
        const prev = await prisma.metaLeadIntake.updateMany({ where: { leadgenId, outcome: "failed" }, data: { outcome: "pending", error: null } });
        return prev.count > 0;
      }
      throw error;
    }
  },
  async finish(leadgenId, outcome, leadId, error) {
    await prisma.metaLeadIntake.update({ where: { leadgenId }, data: { outcome, leadId, error: error ?? null } });
  },
  async formConfig(clinicId, formId) {
    if (!formId) return null;
    const row = await prisma.metaLeadForm.findUnique({ where: { clinicId_formId: { clinicId, formId } } });
    if (!row) return null;
    return { columnId: row.columnId, ownerUserId: row.ownerUserId, fieldMap: parseFieldMap(row.fieldMap), name: row.name, active: row.active };
  },
  async findContacts(clinicId, phone, email) {
    const or: Prisma.CrmLeadWhereInput[] = [];
    for (const p of phone ? phoneVariants(phone) : []) or.push({ phone: { endsWith: p.slice(-9) } });
    if (email) or.push({ email: { equals: email, mode: "insensitive" } });
    if (!or.length) return [];
    return prisma.crmLead.findMany({ where: { clinicId, archived: false, OR: or }, select: { id: true, phone: true, email: true }, take: 20, orderBy: { createdAt: "asc" } });
  },
  async createLead(input) {
    const column = input.columnId ? await prisma.leadColumn.findFirst({ where: { id: input.columnId, clinicId: input.clinicId }, select: { id: true, name: true } }) : null;
    const target =
      column ??
      (await prisma.leadColumn.findFirst({ where: { clinicId: input.clinicId }, orderBy: [{ pipeline: { isDefault: "desc" } }, { position: "asc" }], select: { id: true, name: true } }));
    if (!target) throw new Error("La sede aún no tiene etapas de venta. Créalas en Configuración › Etapas de venta.");
    const now = new Date();
    const lead = await prisma.crmLead.create({
      data: {
        clinicId: input.clinicId,
        columnId: target.id,
        name: input.lead.name,
        channel: "facebook",
        source: "meta_lead_ads",
        ...input.meta,
        phone: input.lead.phone,
        email: input.lead.email,
        mainNote: input.note,
        tags: [`Meta: ${input.formName}`],
        assignedDoctorId: input.ownerUserId,
        // Entra al tablero de seguimiento para contactarlo hoy.
        followUpDate: now,
        communicationsConsent: input.consent,
        communicationsConsentAt: now,
        activities: { create: { type: "created", toValue: target.name, userName: "Lead Ads de Meta" } },
      },
      select: { id: true },
    });
    return lead.id;
  },
  async mergeLead(leadId, input) {
    const lead = await prisma.crmLead.findUnique({ where: { id: leadId }, select: { email: true, tags: true, metaLeadId: true } });
    if (!lead) return;
    const tags = Array.isArray(lead.tags) ? lead.tags.filter((t): t is string => typeof t === "string") : [];
    await prisma.crmLead.update({
      where: { id: leadId },
      data: {
        tags: Array.from(new Set([...tags, "Meta Lead Ads"])),
        ...(input.email && !lead.email ? { email: input.email } : {}),
        ...(lead.metaLeadId ? {} : { source: "meta_lead_ads", ...input.meta }),
        followUpDate: new Date(),
        ...(input.consent ? { communicationsConsent: true, communicationsConsentAt: new Date() } : {}),
      },
    });
    await prisma.crmLeadNote.create({ data: { leadId, text: input.note } });
  },
  async recordConsent({ clinicId, leadId, accepted }) {
    if (!accepted) return;
    const { version } = await activeConsent(clinicId);
    const now = new Date();
    await prisma.consentAcceptance.create({
      data: { clinicId, leadId, version, origin: "lead_ads", accepted: true, channels: { whatsapp: true, email: true, surveys: true }, marketing: false, applied: true },
    });
    await prisma.crmLead.update({ where: { id: leadId }, data: { consentVersion: version, consentAcceptedAt: now, consentOrigin: "lead_ads" } });
  },
  async emit(clinicId, leadId, formId, created) {
    if (created) await FlowEngine.emit(clinicId, { type: "lead_created", channel: "facebook" }, leadId);
    await FlowEngine.emit(clinicId, { type: "meta_lead", formId }, leadId);
  },
};

export async function processLeadgenEvents(events: MetaLeadgenEvent[], store: LeadAdsStore = prismaLeadAdsStore) {
  const out: LeadgenOutcome[] = [];
  for (const e of events) out.push(await ingestLeadgen(e, store));
  return out;
}

// ─── Ajustes del CRM: formularios de la pagina conectada ──────────────────

export async function leadFormsForClinic(clinicId: string) {
  const conn = await prisma.metaConnection.findFirst({
    where: { clinicId, status: "CONNECTED", pageId: { not: null } },
    orderBy: [{ channel: "asc" }, { createdAt: "asc" }],
    select: { pageId: true, pageName: true, accessTokenEnc: true },
  });
  if (!conn?.pageId) return { page: null, forms: [], error: "Para ver tus formularios, primero conecta tu Facebook en Configuración › Conectar WhatsApp e Instagram." };
  const token = readConnectionToken(conn);
  if (!token.ok) return { page: { id: conn.pageId, name: conn.pageName }, forms: [], error: token.reason };
  const [remote, saved, intake] = await Promise.all([
    listLeadgenForms(conn.pageId, token.token).catch((e: Error) => e),
    prisma.metaLeadForm.findMany({ where: { clinicId } }),
    prisma.metaLeadIntake.groupBy({ by: ["formId"], where: { clinicId, outcome: { in: ["created", "merged"] } }, _count: { _all: true } }),
  ]);
  if (remote instanceof Error) {
    return { page: { id: conn.pageId, name: conn.pageName }, forms: [], error: /leads_retrieval|pages_manage_ads|#200/.test(remote.message) ? "Falta un permiso de Facebook para traer a tus interesados: vuelve a conectar la página aceptando «Administrar anuncios» y «Leads»." : remote.message };
  }
  const counts = new Map(intake.map((i) => [i.formId, i._count._all]));
  return {
    page: { id: conn.pageId, name: conn.pageName },
    error: null,
    forms: remote.map((f) => {
      const s = saved.find((x) => x.formId === f.id);
      return {
        id: f.id,
        name: f.name,
        status: f.status,
        questions: f.questions,
        leads: counts.get(f.id) ?? 0,
        config: { columnId: s?.columnId ?? null, ownerUserId: s?.ownerUserId ?? null, fieldMap: parseFieldMap(s?.fieldMap), active: s?.active ?? true },
      };
    }),
  };
}

export async function saveLeadForm(clinicId: string, input: { formId: string; name: string; pageId: string; columnId: string | null; ownerUserId: string | null; fieldMap: Record<string, FieldTarget>; active: boolean }) {
  if (input.columnId && !(await prisma.leadColumn.findFirst({ where: { id: input.columnId, clinicId }, select: { id: true } }))) throw new Error("Etapa no encontrada.");
  if (input.ownerUserId && !(await prisma.clinicMembership.findFirst({ where: { clinicId, userId: input.ownerUserId, status: "ACTIVE" }, select: { id: true } }))) {
    throw new Error("Responsable no encontrado.");
  }
  const data = { name: input.name.slice(0, 120), pageId: input.pageId, columnId: input.columnId, ownerUserId: input.ownerUserId, fieldMap: input.fieldMap as Prisma.InputJsonValue, active: input.active };
  return prisma.metaLeadForm.upsert({ where: { clinicId_formId: { clinicId, formId: input.formId } }, create: { clinicId, formId: input.formId, ...data }, update: data });
}
