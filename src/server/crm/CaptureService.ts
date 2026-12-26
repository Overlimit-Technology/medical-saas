import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { canRunCampaigns } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import type { SessionContext } from "@/server/auth/requireSession";
import { EventError } from "@/server/events/EventsService";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { cleanVisitorId, recordUniqueView, type FormViewStore } from "@/lib/crm/formViews";

/** Contador de vistas únicas sobre la tabla `CrmFormView` (1.1). */
const viewStore: FormViewStore = {
  async insertOnce(formId, visitorId, day) {
    try {
      await prisma.crmFormView.create({ data: { formId, visitorId, day } });
      return true;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false;
      throw e;
    }
  },
  async incrementViews(formId) {
    await prisma.crmForm.update({ where: { id: formId }, data: { views: { increment: 1 } } });
  },
};

/**
 * Captación del CRM (fase 3, D-173 y D-174): formularios públicos que crean Interesados y enlaces
 * cortos con QR que cuentan escaneos. Los formularios solo piden datos de contacto (nunca clínicos)
 * y el consentimiento para comunicaciones se guarda tal como la persona lo marcó.
 */

export const FIELD_TYPES = ["text", "phone", "email", "textarea", "select"] as const;

const fieldSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9_]{1,30}$/),
  label: z.string().trim().min(1, "Cada campo necesita un nombre.").max(60),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});
export type FormField = z.infer<typeof fieldSchema>;

export const formInputSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre del formulario.").max(80),
  title: z.string().trim().min(1, "Escribe el título que verá la persona.").max(120),
  intro: z.string().trim().max(500).optional().default(""),
  fields: z.array(fieldSchema).max(12),
  submitLabel: z.string().trim().min(1).max(40).optional().default("Enviar"),
  thanks: z.string().trim().max(300).optional().default(""),
  columnId: z.string().max(60).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(5).optional().default([]),
  active: z.boolean().optional().default(true),
});
export type FormInput = z.infer<typeof formInputSchema>;

/** Nombre y teléfono siempre van: sin ellos el interesado no sirve para contactar. */
export const BASE_FIELDS: FormField[] = [
  { key: "nombre", label: "Nombre", type: "text", required: true },
  { key: "telefono", label: "Teléfono", type: "phone", required: true },
];
const BASE_KEYS = new Set(BASE_FIELDS.map((f) => f.key));

export const LINK_TARGETS = ["form", "booking", "event", "promotion", "url"] as const;
export const linkInputSchema = z.object({
  name: z.string().trim().min(1, "Escribe un nombre para el enlace.").max(80),
  target: z.enum(LINK_TARGETS),
  targetRef: z.string().max(60).nullable().optional(),
  url: z.string().trim().max(1000).optional().default(""),
  maxUses: z.number().int().min(1).max(100000).nullable().optional(),
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  active: z.boolean().optional().default(true),
});
export type LinkInput = z.infer<typeof linkInputSchema>;

function requireAdmin(s: SessionContext) {
  if (!canRunCampaigns(s)) throw new EventError("Tu cuenta no puede cambiar los formularios ni los enlaces. Pídele ese permiso a administración.");
}

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "formulario";
const shortCode = () => randomBytes(6).toString("base64url").replace(/[-_]/g, "").slice(0, 7).toLowerCase() || randomBytes(4).toString("hex");

function normalizeFields(fields: FormField[]) {
  const extra = fields.filter((f) => !BASE_KEYS.has(f.key));
  const seen = new Set<string>();
  for (const f of extra) {
    if (seen.has(f.key)) throw new EventError("Hay dos campos con la misma clave.");
    seen.add(f.key);
    if (f.type === "select" && !f.options?.length) throw new EventError(`Agrega opciones a «${f.label}».`);
  }
  return [...BASE_FIELDS, ...extra];
}

function cleanUrl(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new EventError("Escribe una dirección completa, que empiece con https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new EventError("Solo se aceptan direcciones web (https://).");
  return url.href;
}

export type FormDto = Awaited<ReturnType<typeof CaptureService.listForms>>[number];
export type LinkDto = Awaited<ReturnType<typeof CaptureService.listLinks>>[number];

export class CaptureService {
  // ─── Formularios ───────────────────────────────────────────────────────────
  static async listForms(session: SessionContext) {
    const rows = await prisma.crmForm.findMany({ where: { clinicId: session.clinicId }, orderBy: { createdAt: "desc" } });
    return rows.map((f) => ({
      id: f.id,
      slug: f.slug,
      name: f.name,
      title: f.title,
      intro: f.intro,
      fields: z.array(fieldSchema).catch(BASE_FIELDS).parse(f.fields),
      submitLabel: f.submitLabel,
      thanks: f.thanks,
      columnId: f.columnId,
      tags: z.array(z.string()).catch([]).parse(f.tags),
      active: f.active,
      views: f.views,
      submissions: f.submissions,
      createdAt: f.createdAt.toISOString(),
    }));
  }

  static async saveForm(session: SessionContext, id: string | null, raw: unknown) {
    requireAdmin(session);
    const input = formInputSchema.parse(raw);
    if (input.columnId) {
      const col = await prisma.leadColumn.findFirst({ where: { id: input.columnId, clinicId: session.clinicId }, select: { id: true } });
      if (!col) throw new EventError("La etapa elegida no existe.");
    }
    const data = { ...input, fields: normalizeFields(input.fields) as unknown as Prisma.InputJsonValue, tags: input.tags, columnId: input.columnId || null };
    if (id) {
      const own = await prisma.crmForm.findFirst({ where: { id, clinicId: session.clinicId }, select: { id: true } });
      if (!own) throw new EventError("No encontramos el formulario.", "NOT_FOUND");
      return prisma.crmForm.update({ where: { id }, data, select: { id: true } });
    }
    const base = slugify(input.name);
    for (let i = 0; i < 5; i += 1) {
      const slug = `${base}-${randomBytes(3).toString("hex")}`;
      try {
        return await prisma.crmForm.create({ data: { ...data, clinicId: session.clinicId, slug }, select: { id: true } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      }
    }
    throw new EventError("No pudimos crear el formulario. Inténtalo de nuevo.");
  }

  static async deleteForm(session: SessionContext, id: string) {
    requireAdmin(session);
    const r = await prisma.crmForm.deleteMany({ where: { id, clinicId: session.clinicId } });
    if (!r.count) throw new EventError("No encontramos el formulario.", "NOT_FOUND");
  }

  /** Lo que ve el público (sin datos internos). Las vistas se cuentan aparte, con `recordView` (1.1). */
  static async publicForm(slug: string) {
    const form = await prisma.crmForm.findUnique({
      where: { slug },
      select: { id: true, title: true, intro: true, fields: true, submitLabel: true, thanks: true, active: true, clinic: { select: { name: true, isActive: true, logo: true, settings: { select: { brandColor: true } } } } },
    });
    if (!form || !form.active || !form.clinic.isActive) return null;
    return {
      title: form.title,
      intro: form.intro,
      fields: z.array(fieldSchema).catch(BASE_FIELDS).parse(form.fields),
      submitLabel: form.submitLabel,
      thanks: form.thanks,
      clinicName: form.clinic.name,
      clinicLogo: form.clinic.logo,
      brandColor: form.clinic.settings?.brandColor ?? null,
    };
  }

  /**
   * 1.1 · Vista única: un visitante anónimo por formulario y por día de Chile, venga de la página o del
   * formulario embebido en el sitio. Devuelve `true` si sumó una vista.
   */
  static async recordView(slug: string, rawVisitorId: unknown) {
    const visitorId = cleanVisitorId(rawVisitorId);
    if (!visitorId) return false;
    const form = await prisma.crmForm.findUnique({ where: { slug }, select: { id: true, active: true } });
    if (!form?.active) return false;
    return recordUniqueView(viewStore, form.id, visitorId);
  }

  /** Envío público: crea el interesado (o suma una nota al que ya existe con ese teléfono o correo). */
  static async submit(slug: string, raw: { values?: Record<string, unknown>; privacy?: unknown; consent?: unknown; source?: unknown; visitorId?: unknown }) {
    if (raw.privacy !== true) throw new EventError("Para enviar, acepta que la clínica use tus datos para contactarte.");
    const form = await prisma.crmForm.findUnique({
      where: { slug },
      select: { id: true, clinicId: true, name: true, fields: true, columnId: true, tags: true, active: true, clinic: { select: { isActive: true } } },
    });
    if (!form || !form.active || !form.clinic.isActive) throw new EventError("Este formulario ya no está disponible.", "CLOSED");
    const fields = z.array(fieldSchema).catch(BASE_FIELDS).parse(form.fields);
    const values: Record<string, string> = {};
    for (const f of fields) {
      const v = typeof raw.values?.[f.key] === "string" ? (raw.values[f.key] as string).trim().slice(0, f.type === "textarea" ? 2000 : 200) : "";
      if (f.required && !v) throw new EventError(`Completa «${f.label}».`);
      if (v && f.type === "email" && !z.string().email().safeParse(v).success) throw new EventError("Revisa el correo.");
      if (v && f.type === "phone" && v.replace(/\D/g, "").length < 8) throw new EventError("Revisa el teléfono.");
      if (v && f.type === "select" && !f.options?.includes(v)) throw new EventError(`Elige una opción de «${f.label}».`);
      values[f.key] = v;
    }
    const consent = raw.consent === true;
    const source = typeof raw.source === "string" ? raw.source.trim().toLowerCase().slice(0, 40) : "";
    const name = values.nombre;
    const phone = values.telefono;
    const emailField = fields.find((f) => f.type === "email");
    const email = emailField ? values[emailField.key]?.toLowerCase() ?? "" : "";
    const detail = fields
      .filter((f) => !BASE_KEYS.has(f.key) && f.type !== "email" && values[f.key])
      .map((f) => `${f.label}: ${values[f.key]}`)
      .join("\n");
    const formTags = z.array(z.string()).catch([]).parse(form.tags);
    const note = `Envió el formulario «${form.name}»${source ? ` (desde ${source})` : ""}.${detail ? `\n${detail}` : ""}`;

    const { leadId, created } = await prisma.$transaction(async (tx) => {
      const known = await tx.crmLead.findFirst({
        where: { clinicId: form.clinicId, archived: false, OR: [{ phone }, ...(email ? [{ email }] : [])] },
        select: { id: true, tags: true, email: true },
      });
      if (known) {
        const tags = Array.isArray(known.tags) ? known.tags.filter((t): t is string => typeof t === "string") : [];
        await tx.crmLead.update({
          where: { id: known.id },
          data: {
            tags: Array.from(new Set([...tags, ...formTags])),
            ...(email && !known.email ? { email } : {}),
            // Solo se registra un consentimiento nuevo cuando la persona lo marca; nunca se retira desde aquí.
            ...(consent ? { communicationsConsent: true, communicationsConsentAt: new Date() } : {}),
          },
        });
        await tx.crmLeadNote.create({ data: { leadId: known.id, text: note } });
        return { leadId: known.id, created: false };
      }
      const column = form.columnId
        ? await tx.leadColumn.findFirst({ where: { id: form.columnId, clinicId: form.clinicId }, select: { id: true, name: true } })
        : null;
      const target =
        column ??
        (await tx.leadColumn.findFirst({ where: { clinicId: form.clinicId }, orderBy: [{ pipeline: { isDefault: "desc" } }, { position: "asc" }], select: { id: true, name: true } }));
      if (!target) throw new EventError("La sede aún no tiene etapas de venta. Créalas en Configuración › Etapas de venta.", "CLOSED");
      const lead = await tx.crmLead.create({
        data: {
          clinicId: form.clinicId,
          columnId: target.id,
          name,
          channel: "website",
          phone,
          email,
          mainNote: note,
          tags: [`Formulario: ${form.name}`, ...formTags],
          communicationsConsent: consent,
          communicationsConsentAt: new Date(),
          activities: { create: { type: "created", toValue: target.name, userName: "Formulario web" } },
        },
        select: { id: true },
      });
      return { leadId: lead.id, created: true };
    });
    await prisma.crmForm.update({ where: { id: form.id }, data: { submissions: { increment: 1 } } });
    // Quien envía también vio el formulario: si su vista no llegó (navegador con bloqueo), se cuenta ahora.
    const visitorId = cleanVisitorId(raw.visitorId);
    if (visitorId) await recordUniqueView(viewStore, form.id, visitorId).catch(() => false);
    if (created) await FlowEngine.emit(form.clinicId, { type: "lead_created", channel: "website" }, leadId);
    await FlowEngine.emit(form.clinicId, { type: "form_submitted", formId: form.id }, leadId);
    return { ok: true };
  }

  // ─── Enlaces cortos y QR ───────────────────────────────────────────────────
  static async listLinks(session: SessionContext) {
    const since = chileDateString(new Date(Date.now() - 13 * 86_400_000));
    const rows = await prisma.crmShortLink.findMany({
      where: { clinicId: session.clinicId },
      orderBy: { createdAt: "desc" },
      include: { days: { where: { day: { gte: since } }, orderBy: { day: "asc" } } },
    });
    return rows.map((l) => ({
      id: l.id,
      code: l.code,
      name: l.name,
      target: l.target as (typeof LINK_TARGETS)[number],
      targetRef: l.targetRef,
      url: l.url,
      maxUses: l.maxUses,
      expiresAt: l.expiresAt ? chileDateString(l.expiresAt) : null,
      active: l.active,
      scans: l.scans,
      days: l.days.map((d) => ({ day: d.day, count: d.count })),
      createdAt: l.createdAt.toISOString(),
    }));
  }

  private static async resolveTarget(session: SessionContext, input: LinkInput) {
    const ref = input.targetRef || null;
    switch (input.target) {
      case "url":
        return { targetRef: null, url: cleanUrl(input.url) };
      case "booking": {
        const s = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { bookingKey: true, bookingEnabled: true } });
        if (!s?.bookingKey || !s.bookingEnabled) throw new EventError("Activa la reserva online de la sede para usar este destino.");
        return { targetRef: null, url: "" };
      }
      case "form": {
        const f = ref && (await prisma.crmForm.findFirst({ where: { id: ref, clinicId: session.clinicId }, select: { id: true } }));
        if (!f) throw new EventError("Elige un formulario.");
        return { targetRef: ref, url: "" };
      }
      case "event": {
        const e = ref && (await prisma.clinicEvent.findFirst({ where: { id: ref, clinicId: session.clinicId }, select: { id: true } }));
        if (!e) throw new EventError("Elige un evento.");
        return { targetRef: ref, url: "" };
      }
      case "promotion": {
        const p = ref && (await prisma.clinicPromotion.findFirst({ where: { id: ref, clinicId: session.clinicId }, select: { id: true } }));
        if (!p) throw new EventError("Elige una promoción.");
        return { targetRef: ref, url: "" };
      }
    }
  }

  static async saveLink(session: SessionContext, id: string | null, raw: unknown) {
    requireAdmin(session);
    const input = linkInputSchema.parse(raw);
    const target = await this.resolveTarget(session, input);
    const data = {
      name: input.name,
      target: input.target,
      ...target,
      maxUses: input.maxUses ?? null,
      // Vence al final del día elegido (hora de Chile, UTC-3 en verano; en invierno vence una hora antes).
      expiresAt: input.expiresAt ? new Date(`${input.expiresAt}T23:59:59-03:00`) : null,
      active: input.active,
    };
    if (id) {
      const own = await prisma.crmShortLink.findFirst({ where: { id, clinicId: session.clinicId }, select: { id: true } });
      if (!own) throw new EventError("No encontramos el enlace.", "NOT_FOUND");
      return prisma.crmShortLink.update({ where: { id }, data, select: { id: true } });
    }
    for (let i = 0; i < 5; i += 1) {
      try {
        return await prisma.crmShortLink.create({ data: { ...data, clinicId: session.clinicId, code: shortCode() }, select: { id: true } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      }
    }
    throw new EventError("No pudimos crear el enlace. Inténtalo de nuevo.");
  }

  static async deleteLink(session: SessionContext, id: string) {
    requireAdmin(session);
    const r = await prisma.crmShortLink.deleteMany({ where: { id, clinicId: session.clinicId } });
    if (!r.count) throw new EventError("No encontramos el enlace.", "NOT_FOUND");
  }

  /** Abre un enlace corto: cuenta el escaneo y devuelve el destino (ruta interna o URL externa). */
  static async open(code: string): Promise<{ to: string } | { closed: string }> {
    const link = await prisma.crmShortLink.findUnique({
      where: { code },
      select: { id: true, clinicId: true, target: true, targetRef: true, url: true, maxUses: true, expiresAt: true, active: true, scans: true, clinic: { select: { isActive: true } } },
    });
    if (!link || !link.clinic.isActive) return { closed: "Este enlace no existe." };
    if (!link.active) return { closed: "Este enlace está desactivado." };
    if (link.expiresAt && link.expiresAt < new Date()) return { closed: "Este enlace ya venció." };
    if (link.maxUses != null && link.scans >= link.maxUses) return { closed: "Este enlace ya alcanzó su límite de usos." };

    let to: string | null = null;
    if (link.target === "url") to = link.url;
    else if (link.target === "booking") {
      const s = await prisma.clinicSettings.findUnique({ where: { clinicId: link.clinicId }, select: { bookingKey: true, bookingEnabled: true } });
      if (s?.bookingKey && s.bookingEnabled) to = `/reservar/${encodeURIComponent(s.bookingKey)}`;
    } else if (link.target === "form" && link.targetRef) {
      const f = await prisma.crmForm.findFirst({ where: { id: link.targetRef, clinicId: link.clinicId, active: true }, select: { slug: true } });
      if (f) to = `/f/${f.slug}?ref=qr`;
    } else if (link.target === "event" && link.targetRef) {
      const e = await prisma.clinicEvent.findFirst({ where: { id: link.targetRef, clinicId: link.clinicId }, select: { slug: true } });
      if (e) to = `/e/${e.slug}?ref=qr`;
    } else if (link.target === "promotion" && link.targetRef) {
      const p = await prisma.clinicPromotion.findFirst({ where: { id: link.targetRef, clinicId: link.clinicId }, select: { slug: true } });
      if (p) to = `/p/${p.slug}?ref=qr`;
    }
    if (!to) return { closed: "El destino de este enlace ya no está disponible." };

    const day = chileDateString(new Date());
    await prisma
      .$transaction([
        prisma.crmShortLink.update({ where: { id: link.id }, data: { scans: { increment: 1 } } }),
        prisma.crmShortLinkDay.upsert({ where: { linkId_day: { linkId: link.id, day } }, create: { linkId: link.id, day, count: 1 }, update: { count: { increment: 1 } } }),
      ])
      .catch((error) => console.error("[captacion] no se pudo contar el escaneo", error));
    return { to };
  }
}
