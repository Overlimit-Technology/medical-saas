import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseChannelConsent } from "@/lib/crm/contacts";
import { toE164, whatsappRecipient } from "@/lib/phone";
import { quietUntil } from "@/lib/quietHours";
import { sendEmail } from "@/server/notifications/email";
import { MetaGraphError, sendWhatsAppTemplateMessage } from "@/server/chat-meta/metaGraph";
import { findSendingConnection, readConnectionToken } from "@/server/chat-meta/metaConnections";
import { withRevocationCheck } from "@/server/chat-meta/connectionRevocation";
import { catalogByKey, cleanParam, fillTemplate, type TemplateKey } from "@/server/messaging/catalog";
import { reminderButtonPayload } from "@/lib/messaging/reminderButtons";
import { hasConsent } from "@/lib/consent/consent";
import { WhatsAppQuota } from "@/server/messaging/whatsappQuota";
import { describeBlocked, planChannels, type Channel, type RecipientFacts, type RequestedChannel } from "@/server/messaging/policy";

/**
 * PS12 · Único punto de salida de mensajes a pacientes e interesados.
 *
 * `MessagingService.send()` elige el canal, revisa consentimiento por canal y baja (policy.ts), respeta las horas
 * de silencio de la sede (deja el envío en cola hasta que terminen), manda la plantilla aprobada por WhatsApp o el
 * mismo texto por correo, y deja CADA intento en `OutboundMessage` (también lo que no se envió y por qué).
 * Si WhatsApp falla con «auto», se intenta por correo y el registro de correo apunta al fallido (`fallbackFromId`).
 */
export type SendInput = {
  clinicId: string;
  patientId?: string | null;
  leadId?: string | null;
  channel: RequestedChannel;
  template: TemplateKey;
  variables: string[];
  /** Para qué es (recordatorio, confirmacion, lista_espera, documento, encuesta, prueba…). */
  purpose: string;
  createdByUserId?: string | null;
  /** Solo el envío de prueba: ignora horas de silencio y se manda a una dirección escrita a mano. */
  testAddress?: { email?: string | null; phone?: string | null };
  /** Correo propio de la sede (Avisos automáticos): reemplaza el texto del catálogo cuando sale por correo. */
  emailOverride?: { subject: string; html: string } | null;
  /** Solo pruebas o llamadores con su propio envío de correo. */
  emailSender?: Deps["sendEmail"];
};

export type SendResult = { id: string; status: "QUEUED" | "SENT" | "FAILED" | "SKIPPED"; channel: Channel | RequestedChannel; reason?: string };

export class MessagingError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "MessagingError";
  }
}

type Deps = {
  sendEmail: (input: { to: string; subject: string; text: string; html: string }) => Promise<{ ok: true; messageId?: string } | { ok: false; error: string }>;
  sendWhatsApp: (input: { clinicId: string; to: string; name: string; language: string; params: string[]; quickReplyPayloads?: string[] }) => Promise<string | null>;
  now: () => Date;
};

const realDeps: Deps = {
  sendEmail: (input) => sendEmail({ origin: "", ...input }),
  sendWhatsApp: async (input) => {
    // 2.3: los avisos automaticos salen del numero por defecto de la sede.
    const connection = await findSendingConnection(input.clinicId, "WHATSAPP", null);
    if (!connection?.phoneNumberId) throw new MetaGraphError("WhatsApp no está conectado en la sede.", null, null, 400);
    const token = readConnectionToken(connection);
    if (!token.ok) throw new MetaGraphError(token.reason, null, null, 400);
    const phoneNumberId = connection.phoneNumberId;
    // 2.1: si Meta rechaza el token, la conexión queda desconectada y se avisa a administración.
    return withRevocationCheck(connection.id, () =>
      sendWhatsAppTemplateMessage({ phoneNumberId, token: token.token, to: input.to, name: input.name, language: input.language, bodyParameters: input.params, quickReplyPayloads: input.quickReplyPayloads })
    );
  },
  now: () => new Date(),
};
let deps: Deps = realDeps;
/** Solo pruebas. */
export function setMessagingDepsForTests(next: Partial<Deps> | null) {
  deps = next ? { ...realDeps, ...next } : realDeps;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const linkify = (escaped: string) => escaped.replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#0f766e">${url}</a>`);

function emailFor(clinicName: string, subject: string, text: string) {
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f5f7f8;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#ffffff;border-radius:16px;padding:24px;border:1px solid #e2e8f0">
<p style="margin:0 0 12px;font-size:13px;color:#64748b">${escapeHtml(clinicName)}</p>
<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(subject)}</h1>
<p style="margin:0;font-size:15px;line-height:1.6">${linkify(escapeHtml(text))}</p>
</div>
<p style="margin:16px 0 0;font-size:12px;color:#94a3b8">Mensaje enviado por ${escapeHtml(clinicName)} con Zensya.</p>
</div></body></html>`;
  return { subject: `${subject} · ${clinicName}`, text: `${text}\n\n${clinicName}`, html };
}

type Recipient = RecipientFacts & { name: string };

async function loadRecipient(input: SendInput): Promise<Recipient> {
  if (input.testAddress) {
    return {
      name: "Prueba",
      email: input.testAddress.email?.trim() || null,
      phoneE164: toE164(input.testAddress.phone),
      communicationsConsent: true,
      channelConsent: {},
    };
  }
  if (input.patientId) {
    const p = await prisma.patient.findFirst({
      where: { id: input.patientId, clinicId: input.clinicId },
      select: { firstName: true, email: true, phone: true, communicationsConsent: true, channelConsent: true, consentAcceptedAt: true, surveysConsent: true },
    });
    if (!p) throw new MessagingError("Paciente no encontrado.", 404);
    return {
      name: p.firstName,
      email: p.email?.trim() || null,
      phoneE164: toE164(p.phone),
      communicationsConsent: p.communicationsConsent,
      channelConsent: parseChannelConsent(p.channelConsent),
      // 2.6: sin consentimiento único, solo correo transaccional.
      consented: hasConsent(p),
      surveysOff: p.surveysConsent === false,
    };
  }
  if (input.leadId) {
    const l = await prisma.crmLead.findFirst({
      where: { id: input.leadId, clinicId: input.clinicId },
      select: { name: true, email: true, phone: true, communicationsConsent: true, channelConsent: true, consentAcceptedAt: true },
    });
    if (!l) throw new MessagingError("Interesado no encontrado.", 404);
    return {
      name: l.name,
      email: l.email?.trim() || null,
      phoneE164: toE164(l.phone),
      communicationsConsent: l.communicationsConsent,
      channelConsent: parseChannelConsent(l.channelConsent),
      consented: hasConsent(l),
    };
  }
  throw new MessagingError("Falta a quién enviar.", 400);
}

/** Error de Meta en palabras para el equipo (sin datos del paciente). */
function whatsappError(error: unknown) {
  if (error instanceof MetaGraphError) {
    if (error.code === 131026) return "El número no tiene WhatsApp o no puede recibir mensajes.";
    if (error.code === 132000 || error.code === 132001) return "La plantilla no existe en Meta o no coincide con sus variables.";
    if (error.code === 132015 || error.code === 132016) return "Meta pausó o desactivó la plantilla por su calidad.";
    if (error.code === 131056 || error.code === 130429 || error.code === 80007 || error.code === 4) return "Se alcanzó el límite de envíos de Meta. Se intentará más tarde.";
    return error.message.slice(0, 300);
  }
  return "No se pudo enviar por WhatsApp.";
}

type DeliverCtx = {
  clinicId: string;
  whatsappSkipCode?: string | null;
  patientId?: string | null;
  clinicName: string;
  recipient: Recipient;
  templateKey: TemplateKey;
  params: string[];
  waTemplate: { name: string; language: string } | null;
  emailOverride?: SendInput["emailOverride"];
  emailSender?: Deps["sendEmail"];
};

async function deliverOnce(row: { id: string }, channel: Channel, ctx: DeliverCtx) {
  const cat = catalogByKey(ctx.templateKey)!;
  const now = deps.now();
  if (channel === "whatsapp") {
    const to = ctx.recipient.phoneE164!;
    try {
      // 2.2: los botones Confirmar/Cancelar llevan el paciente; la respuesta vuelve por el webhook.
      const quickReplyPayloads = cat.buttons?.length && ctx.patientId ? cat.buttons.map((b) => reminderButtonPayload(b.action, ctx.patientId!)) : undefined;
      const wamid = await deps.sendWhatsApp({ clinicId: ctx.clinicId, to: whatsappRecipient(to), name: ctx.waTemplate!.name, language: ctx.waTemplate!.language, params: ctx.params, quickReplyPayloads });
      await prisma.outboundMessage.update({ where: { id: row.id }, data: { channel, toAddress: to, templateName: ctx.waTemplate!.name, status: "SENT", sentAt: now, providerMessageId: wamid ?? undefined, error: null } });
      // 2.4: cada mensaje aceptado por Meta cuenta para el cupo del mes.
      await WhatsAppQuota.record(ctx.clinicId, now);
      return { ok: true as const };
    } catch (error) {
      const message = whatsappError(error);
      await prisma.outboundMessage.update({ where: { id: row.id }, data: { channel, toAddress: to, templateName: ctx.waTemplate!.name, status: "FAILED", failedAt: now, error: message } });
      return { ok: false as const, error: message };
    }
  }
  const to = ctx.recipient.email!;
  const base = emailFor(ctx.clinicName, cat.subject, fillTemplate(cat.body, ctx.params));
  const mail = ctx.emailOverride ? { subject: ctx.emailOverride.subject, html: ctx.emailOverride.html, text: base.text } : base;
  const res = await (ctx.emailSender ?? deps.sendEmail)({ to, ...mail });
  if (res.ok) {
    await prisma.outboundMessage.update({ where: { id: row.id }, data: { channel, toAddress: to, whatsappSkipCode: ctx.whatsappSkipCode ?? null, status: "SENT", sentAt: now, error: null } });
    return { ok: true as const };
  }
  await prisma.outboundMessage.update({ where: { id: row.id }, data: { channel, toAddress: to, whatsappSkipCode: ctx.whatsappSkipCode ?? null, status: "FAILED", failedAt: now, error: res.error.slice(0, 300) } });
  return { ok: false as const, error: res.error };
}

/** Envía (o deja en cola, o registra por qué no) usando la fila ya creada. */
async function processRow(rowId: string, input: SendInput, options: { ignoreQuiet: boolean }): Promise<SendResult> {
  const cat = catalogByKey(input.template);
  if (!cat) throw new MessagingError("Plantilla desconocida.", 400);
  if (input.variables.length !== cat.variables.length) throw new MessagingError(`La plantilla necesita ${cat.variables.length} datos.`, 400);
  const params = input.variables.map(cleanParam);

  const [recipient, clinic, settings, connection, waTemplate] = await Promise.all([
    loadRecipient(input),
    prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { name: true } }),
    prisma.clinicSettings.findUnique({ where: { clinicId: input.clinicId }, select: { crmQuietStart: true, crmQuietEnd: true } }),
    prisma.metaConnection.findFirst({ where: { clinicId: input.clinicId, channel: "WHATSAPP", status: "CONNECTED", phoneNumberId: { not: null } }, select: { id: true } }),
    prisma.whatsAppTemplate.findUnique({ where: { clinicId_key: { clinicId: input.clinicId, key: input.template } }, select: { name: true, language: true, status: true } }),
  ]);
  const transactional = cat.transactional || input.purpose === "prueba";
  // 2.6: la encuesta es una finalidad propia del consentimiento (no es publicidad).
  const kind = transactional ? "transactional" : input.template === "encuesta" ? "survey" : "marketing";
  // 2.4: sin cobro por mensaje extra, el cupo agotado saca a WhatsApp (los avisos siguen por correo).
  const quota = connection ? await WhatsAppQuota.status(input.clinicId, deps.now()).catch(() => null) : null;
  const plan = planChannels(input.channel, recipient, kind, {
    connected: Boolean(connection),
    templateApproved: waTemplate?.status === "APPROVED",
    quotaReached: quota ? !quota.allowed : false,
  });

  if (!plan.usable.length) {
    const reason = describeBlocked(plan.blocked);
    const first = plan.blocked[0]?.channel ?? (input.channel === "auto" ? "email" : input.channel);
    await prisma.outboundMessage.update({ where: { id: rowId }, data: { channel: first, status: "SKIPPED", skipReason: reason } });
    return { id: rowId, status: "SKIPPED", channel: first, reason };
  }

  if (!options.ignoreQuiet) {
    const until = quietUntil(settings?.crmQuietStart, settings?.crmQuietEnd, deps.now());
    if (until) {
      await prisma.outboundMessage.update({ where: { id: rowId }, data: { channel: input.channel, status: "QUEUED", sendAfter: until } });
      return { id: rowId, status: "QUEUED", channel: input.channel, reason: "Horas de silencio de la sede: sale cuando terminen." };
    }
  }

  // 2.5: si se pidió «auto» y WhatsApp quedó fuera, el correo guarda por qué (para «Estado del canal»).
  const waSkip = plan.blocked.find((b) => b.channel === "whatsapp")?.code ?? null;
  const ctx: DeliverCtx = {
    clinicId: input.clinicId,
    whatsappSkipCode: input.channel === "auto" ? waSkip : null,
    patientId: input.patientId ?? null,
    clinicName: clinic?.name ?? "Tu clínica",
    recipient,
    templateKey: input.template,
    params,
    waTemplate: waTemplate ? { name: waTemplate.name, language: waTemplate.language } : null,
    emailOverride: input.emailOverride,
    emailSender: input.emailSender,
  };
  let currentId = rowId;
  let lastError = "";
  for (let i = 0; i < plan.usable.length; i++) {
    const channel = plan.usable[i];
    const result = await deliverOnce({ id: currentId }, channel, ctx);
    if (result.ok) return { id: currentId, status: "SENT", channel };
    lastError = result.error;
    const next = plan.usable[i + 1];
    if (next) {
      if (channel === "whatsapp") ctx.whatsappSkipCode = "WA_FAILED";
      const fallback = await prisma.outboundMessage.create({
        data: { whatsappSkipCode: channel === "whatsapp" ? "WA_FAILED" : null, clinicId: input.clinicId, patientId: input.patientId ?? null, leadId: input.leadId ?? null, channel: next, purpose: input.purpose, templateKey: input.template, variables: params as Prisma.InputJsonValue, status: "QUEUED", fallbackFromId: currentId, createdByUserId: input.createdByUserId ?? null },
      });
      currentId = fallback.id;
    }
  }
  return { id: currentId, status: "FAILED", channel: plan.usable[plan.usable.length - 1], reason: lastError };
}

export class MessagingService {
  static async send(input: SendInput): Promise<SendResult> {
    const cat = catalogByKey(input.template);
    if (!cat) throw new MessagingError("Plantilla desconocida.", 400);
    const row = await prisma.outboundMessage.create({
      data: {
        clinicId: input.clinicId,
        patientId: input.patientId ?? null,
        leadId: input.leadId ?? null,
        channel: input.channel,
        purpose: input.purpose.slice(0, 40),
        templateKey: input.template,
        variables: input.variables.map(cleanParam) as Prisma.InputJsonValue,
        status: "QUEUED",
        createdByUserId: input.createdByUserId ?? null,
      },
    });
    try {
      return await processRow(row.id, input, { ignoreQuiet: Boolean(input.testAddress) });
    } catch (error) {
      // Datos inválidos o destinatario inexistente: la fila no sirve de registro de un envío.
      if (error instanceof MessagingError) await prisma.outboundMessage.delete({ where: { id: row.id } }).catch(() => undefined);
      throw error;
    }
  }

  /** Cron: envía lo que quedó en cola por horas de silencio y ya puede salir. Reclama cada fila antes de enviarla. */
  static async dispatchQueued(limit = 50) {
    const due = await prisma.outboundMessage.findMany({
      where: { status: "QUEUED", sendAfter: { lte: deps.now() } },
      orderBy: { sendAfter: "asc" },
      take: limit,
    });
    let sent = 0;
    let failed = 0;
    for (const row of due) {
      const claimed = await prisma.outboundMessage.updateMany({ where: { id: row.id, status: "QUEUED" }, data: { status: "SENDING" } });
      if (!claimed.count) continue;
      try {
        const r = await processRow(
          row.id,
          { clinicId: row.clinicId, patientId: row.patientId, leadId: row.leadId, channel: row.channel as RequestedChannel, template: row.templateKey as TemplateKey, variables: (row.variables as string[]) ?? [], purpose: row.purpose, createdByUserId: row.createdByUserId },
          { ignoreQuiet: true },
        );
        if (r.status === "SENT") sent++;
        else failed++;
      } catch (error) {
        failed++;
        await prisma.outboundMessage.update({ where: { id: row.id }, data: { status: "FAILED", failedAt: deps.now(), error: error instanceof Error ? error.message.slice(0, 300) : "Error" } });
      }
    }
    return { processed: due.length, sent, failed };
  }

  /** Webhook de Meta: enviado → entregado → leído (nunca retrocede); fallido guarda el motivo. */
  static async applyProviderStatus(input: { providerMessageId: string; status: "SENT" | "DELIVERED" | "READ" | "FAILED"; errorMessage?: string | null; at?: Date }) {
    const at = input.at ?? deps.now();
    const order = ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"];
    const row = await prisma.outboundMessage.findUnique({ where: { providerMessageId: input.providerMessageId }, select: { id: true, status: true } });
    if (!row) return false;
    if (input.status === "FAILED") {
      await prisma.outboundMessage.update({ where: { id: row.id }, data: { status: "FAILED", failedAt: at, error: input.errorMessage?.slice(0, 300) ?? "Meta informó que no se entregó." } });
      return true;
    }
    if (row.status === "FAILED" || order.indexOf(input.status) <= order.indexOf(row.status)) return false;
    await prisma.outboundMessage.update({
      where: { id: row.id },
      data: { status: input.status, ...(input.status === "DELIVERED" ? { deliveredAt: at } : {}), ...(input.status === "READ" ? { readAt: at } : {}) },
    });
    return true;
  }

  /** Línea de tiempo de envíos de un paciente (sin el texto: plantilla, canal, estado y motivo). */
  static async forPatient(clinicId: string, patientId: string, take = 50) {
    return prisma.outboundMessage.findMany({
      where: { clinicId, patientId },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, channel: true, purpose: true, templateKey: true, status: true, skipReason: true, error: true, sentAt: true, deliveredAt: true, readAt: true, failedAt: true, sendAfter: true, createdAt: true, fallbackFromId: true },
    });
  }
}
