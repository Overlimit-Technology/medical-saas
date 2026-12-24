import { prisma } from "@/lib/prisma";
import { createMessageTemplate, graphRequest, listMessageTemplates } from "@/server/chat-meta/metaGraph";
import { findConnectionForTemplates, readConnectionToken } from "@/server/chat-meta/metaConnections";
import { TEMPLATES_IN_USE, TEMPLATE_CATALOG, catalogByKey, catalogByName, metaTemplateComponents, templateProblems } from "@/server/messaging/catalog";

/** PS12 · Plantillas de utilidad por sede, su estado en Meta y la calidad del número. */

export class MessagingSetupError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "MessagingSetupError";
  }
}

const META_STATUSES = new Set(["APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL", "PENDING_DELETION", "DELETED", "LIMIT_EXCEEDED"]);
const normStatus = (s: string | null | undefined) => {
  const v = (s ?? "").toUpperCase();
  return META_STATUSES.has(v) ? v : "PENDING";
};

/** Crea las filas del catálogo que falten (estado «sin enviar a Meta»). Idempotente. */
export async function ensureCatalog(clinicId: string) {
  const existing = await prisma.whatsAppTemplate.findMany({ where: { clinicId }, select: { key: true } });
  const have = new Set(existing.map((e) => e.key));
  const missing = TEMPLATE_CATALOG.filter((t) => !have.has(t.key));
  if (missing.length) {
    await prisma.whatsAppTemplate.createMany({
      data: missing.map((t) => ({ clinicId, key: t.key, name: t.name, body: t.body, category: t.category, language: t.language, variableCount: t.variables.length })),
      skipDuplicates: true,
    });
  }
  return prisma.whatsAppTemplate.findMany({ where: { clinicId }, orderBy: { createdAt: "asc" } });
}

async function templateConnection(clinicId: string) {
  const connection = await findConnectionForTemplates(clinicId);
  if (!connection?.wabaId) throw new MessagingSetupError("Conecta primero WhatsApp en la sede (Configuración › Conectar WhatsApp e Instagram).", 409);
  const token = readConnectionToken(connection);
  if (!token.ok) throw new MessagingSetupError(token.reason, 409);
  return { connection, token: token.token, wabaId: connection.wabaId };
}

/** Trae de Meta el estado de las plantillas del catálogo. */
export async function syncTemplateStatuses(clinicId: string) {
  await ensureCatalog(clinicId);
  const { token, wabaId } = await templateConnection(clinicId);
  const remote = await listMessageTemplates(wabaId, token);
  const now = new Date();
  for (const t of remote) {
    const cat = catalogByName(t.name);
    if (!cat) continue;
    await prisma.whatsAppTemplate.updateMany({
      where: { clinicId, key: cat.key },
      data: { status: normStatus(t.status), rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null, metaTemplateId: t.id ?? undefined, language: t.language || undefined, statusAt: now },
    });
  }
  return prisma.whatsAppTemplate.findMany({ where: { clinicId }, orderBy: { createdAt: "asc" } });
}

/** Envía una plantilla del catálogo a revisión de Meta. */
export async function submitTemplate(clinicId: string, key: string) {
  const cat = catalogByKey(key);
  if (!cat) throw new MessagingSetupError("Esa plantilla no está en el catálogo.", 404);
  await ensureCatalog(clinicId);
  const row = await prisma.whatsAppTemplate.findUnique({ where: { clinicId_key: { clinicId, key } } });
  if (row && ["APPROVED", "PENDING"].includes(row.status)) throw new MessagingSetupError("Esta plantilla ya está enviada a Meta.", 409);
  const problems = templateProblems(cat);
  if (problems.length) throw new MessagingSetupError(`La plantilla no cumple las reglas de Meta: ${problems.join(", ")}.`, 400);
  const { token, wabaId } = await templateConnection(clinicId);
  const created = await createMessageTemplate(wabaId, token, {
    name: cat.name,
    category: cat.category,
    language: row?.language ?? cat.language,
    components: metaTemplateComponents(cat),
  });
  return prisma.whatsAppTemplate.update({
    where: { clinicId_key: { clinicId, key } },
    // El texto enviado queda guardado: si el catálogo cambia después, se sabe qué aprobó Meta.
    data: { status: normStatus(created.status), metaTemplateId: created.id, body: cat.body, category: cat.category, submittedAt: new Date(), statusAt: new Date(), rejectedReason: null },
  });
}

/** Pide de una vez la aprobación de todos los textos en uso que falten. Uno que falle no frena a los demás. */
export async function submitMissingTemplates(clinicId: string) {
  const rows = await ensureCatalog(clinicId);
  await templateConnection(clinicId); // sin WhatsApp conectado, un solo aviso claro
  const failed: Array<{ key: string; error: string }> = [];
  let sent = 0;
  for (const key of TEMPLATES_IN_USE) {
    const row = rows.find((r) => r.key === key);
    if (row && ["APPROVED", "PENDING", "IN_APPEAL"].includes(row.status)) continue;
    try {
      await submitTemplate(clinicId, key);
      sent++;
    } catch (error) {
      failed.push({ key, error: error instanceof Error ? error.message : "No se pudo enviar." });
    }
  }
  return { sent, failed };
}

/** Webhook `message_template_status_update`: actualiza la plantilla en las sedes de esa WABA. */
export async function applyTemplateStatusEvent(input: { wabaId: string | null; name: string; language?: string | null; event: string; reason?: string | null }) {
  if (!input.wabaId || !catalogByName(input.name)) return 0;
  const clinics = await prisma.metaConnection.findMany({ where: { wabaId: input.wabaId, channel: "WHATSAPP" }, select: { clinicId: true } });
  if (!clinics.length) return 0;
  const result = await prisma.whatsAppTemplate.updateMany({
    where: { clinicId: { in: clinics.map((c) => c.clinicId) }, name: input.name, ...(input.language ? { language: input.language } : {}) },
    data: { status: normStatus(input.event), rejectedReason: input.reason && input.reason !== "NONE" ? input.reason.slice(0, 300) : null, statusAt: new Date() },
  });
  return result.count;
}

/** Webhook `phone_number_quality_update`: guarda el límite y, si viene, la calidad. */
export async function applyQualityEvent(input: { wabaId: string | null; displayPhoneNumber: string | null; event: string; currentLimit?: string | null }) {
  if (!input.wabaId) return 0;
  const quality = input.event === "FLAGGED" ? "RED" : input.event === "UNFLAGGED" ? "GREEN" : undefined;
  const digits = (input.displayPhoneNumber ?? "").replace(/\D/g, "");
  const rows = await prisma.metaConnection.findMany({ where: { wabaId: input.wabaId, channel: "WHATSAPP" }, select: { id: true, displayPhoneNumber: true } });
  const targets = rows.filter((r) => !digits || (r.displayPhoneNumber ?? "").replace(/\D/g, "") === digits);
  for (const r of targets) {
    await prisma.metaConnection.update({
      where: { id: r.id },
      data: { ...(quality ? { qualityRating: quality } : {}), ...(input.currentLimit ? { messagingLimitTier: input.currentLimit.slice(0, 40) } : {}), qualityCheckedAt: new Date() },
    });
  }
  return targets.length;
}

/** Pregunta a Meta la calidad y el límite del número conectado. */
export async function refreshQuality(clinicId: string) {
  const connection = await prisma.metaConnection.findFirst({ where: { clinicId, channel: "WHATSAPP", status: "CONNECTED", phoneNumberId: { not: null } }, orderBy: { createdAt: "asc" } });
  if (!connection?.phoneNumberId) throw new MessagingSetupError("Conecta primero WhatsApp en la sede.", 409);
  const token = readConnectionToken(connection);
  if (!token.ok) throw new MessagingSetupError(token.reason, 409);
  const data = await graphRequest<{ quality_rating?: string; messaging_limit_tier?: string; display_phone_number?: string; verified_name?: string }>(connection.phoneNumberId, {
    token: token.token,
    query: { fields: "quality_rating,messaging_limit_tier,display_phone_number,verified_name" },
  });
  return prisma.metaConnection.update({
    where: { id: connection.id },
    data: {
      qualityRating: data.quality_rating?.slice(0, 20) ?? connection.qualityRating,
      messagingLimitTier: data.messaging_limit_tier?.slice(0, 40) ?? connection.messagingLimitTier,
      displayPhoneNumber: data.display_phone_number ?? connection.displayPhoneNumber,
      verifiedName: data.verified_name ?? connection.verifiedName,
      qualityCheckedAt: new Date(),
    },
  });
}
