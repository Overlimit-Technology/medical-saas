import type { MetaConnection } from "@prisma/client";
import { z } from "zod";
import { AuditService } from "@/server/audit/AuditService";
import { prisma } from "@/lib/prisma";
import { isRateLimited } from "./webhookGuards";
import { findConnectionForTemplates, readConnectionToken } from "./metaConnections";
import {
  MetaGraphError,
  createMessageTemplate,
  listMessageTemplates,
  type GraphTemplate,
} from "./metaGraph";

// Plantillas de WhatsApp: fuera de la ventana de 24 h Meta solo deja escribir con una plantilla aprobada.
// Se listan y crean con POST/GET /{WABA_ID}/message_templates (permiso whatsapp_business_management) y se
// envian con POST /{PHONE_NUMBER_ID}/messages type "template". Reglas de formato segun la documentacion de
// Meta (no estan en el informe 05; las marcadas "NO VERIFICADO" salen de la documentacion general de la API).

export const TEMPLATE_LANGUAGES = ["es", "es_CL"] as const;
export const TEMPLATE_CATEGORIES = ["UTILITY", "MARKETING"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export const MAX_TEMPLATE_BODY = 1024;
export const MAX_TEMPLATE_PARAM = 200;

// Limite de destinatarios unicos por 24 h al inicio (informe 05, seccion 5); configurable.
export function dailyTemplateRecipientLimit() {
  const configured = Number(process.env.META_TEMPLATE_DAILY_RECIPIENTS_LIMIT);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 250;
}

// ---------- Funciones puras (sin red ni base de datos) ----------

const VARIABLE_RE = /\{\{(\d+)\}\}/g;

// Variables {{1}}, {{2}}... en orden. Devuelve cuantas hay o lanza si no son consecutivas.
export function countVariables(body: string) {
  const found = Array.from(body.matchAll(VARIABLE_RE)).map((match) => Number(match[1]));
  const unique = Array.from(new Set(found)).sort((a, b) => a - b);
  unique.forEach((value, index) => {
    if (value !== index + 1) throw new TemplateValidationError("Las variables deben ser {{1}}, {{2}}... sin saltos.");
  });
  return unique.length;
}

export class TemplateValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateValidationError";
  }
}

export const createTemplateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Escribe un nombre.")
      .max(120, "El nombre es demasiado largo.")
      .regex(/^[a-z0-9_]+$/, "El nombre solo admite minusculas, numeros y guion bajo (sin espacios ni tildes)."),
    category: z.enum(TEMPLATE_CATEGORIES),
    language: z.enum(TEMPLATE_LANGUAGES).default("es"),
    body: z.string().trim().min(1, "Escribe el cuerpo del mensaje.").max(MAX_TEMPLATE_BODY, "El cuerpo supera los 1024 caracteres."),
    examples: z.array(z.string().trim().min(1).max(MAX_TEMPLATE_PARAM)).max(20).default([]),
  })
  .superRefine((value, ctx) => {
    let count = 0;
    try {
      count = countVariables(value.body);
    } catch (error) {
      ctx.addIssue({ code: "custom", path: ["body"], message: (error as Error).message });
      return;
    }
    // NO VERIFICADO: Meta suele rechazar cuerpos que empiezan o terminan con una variable.
    if (/^\s*\{\{\d+\}\}/.test(value.body) || /\{\{\d+\}\}\s*$/.test(value.body)) {
      ctx.addIssue({ code: "custom", path: ["body"], message: "El cuerpo no puede empezar ni terminar con una variable." });
    }
    if (value.examples.length !== count) {
      ctx.addIssue({
        code: "custom",
        path: ["examples"],
        message: count === 0 ? "Sin variables no se necesitan ejemplos." : `Escribe un ejemplo para cada una de las ${count} variables.`,
      });
    }
  });

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;

export type PublicTemplate = {
  id: string | null;
  name: string;
  status: "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED" | "OTHER";
  statusLabel: string;
  category: string;
  categoryLabel: string;
  language: string;
  body: string;
  variableCount: number;
  rejectedReason: string | null;
};

const STATUS_LABELS: Record<PublicTemplate["status"], string> = {
  APPROVED: "Aprobada",
  PENDING: "En revision",
  REJECTED: "Rechazada",
  PAUSED: "Pausada",
  DISABLED: "Deshabilitada",
  OTHER: "Otro estado",
};

export function extractBodyText(components: GraphTemplate["components"]) {
  return components?.find((item) => item.type === "BODY")?.text ?? "";
}

export function toPublicTemplate(template: GraphTemplate): PublicTemplate {
  const status = (["APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED"] as const).find(
    (item) => item === template.status
  ) ?? "OTHER";
  const body = extractBodyText(template.components);
  let variableCount = 0;
  try {
    variableCount = countVariables(body);
  } catch {
    variableCount = Array.from(body.matchAll(VARIABLE_RE)).length;
  }
  return {
    id: template.id ?? null,
    name: template.name,
    status,
    statusLabel: STATUS_LABELS[status],
    category: template.category,
    categoryLabel: template.category === "MARKETING" ? "Marketing" : template.category === "UTILITY" ? "Utilidad" : "Autenticacion",
    language: template.language,
    body,
    variableCount,
    rejectedReason: template.status === "REJECTED" && template.rejected_reason && template.rejected_reason !== "NONE" ? template.rejected_reason : null,
  };
}

// Meta no admite saltos de linea, tabuladores ni mas de 4 espacios seguidos dentro de una variable (NO VERIFICADO).
export function sanitizeTemplateParam(value: string) {
  return value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, MAX_TEMPLATE_PARAM);
}

export function renderTemplate(body: string, params: string[]) {
  return body.replace(VARIABLE_RE, (_all, index: string) => params[Number(index) - 1] ?? "");
}

export const sendTemplateSchema = z.object({
  conversationId: z.string().min(1).max(64),
  templateName: z.string().trim().regex(/^[a-z0-9_]{1,512}$/),
  language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/),
  params: z.array(z.string().max(1000)).max(20).default([]),
  clientMessageId: z.string().min(8).max(64).optional(),
});

// ---------- Acceso a la WABA de la sede ----------

type TemplateConnection = { connection: MetaConnection; wabaId: string; token: string };

export class TemplateError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "TemplateError";
  }
}

async function templateConnection(clinicId: string, connection?: MetaConnection | null): Promise<TemplateConnection> {
  const row = connection ?? (await findConnectionForTemplates(clinicId));
  if (!row || !row.wabaId) {
    throw new TemplateError("WhatsApp no está conectado. Conéctalo en Configuración › Conectar WhatsApp e Instagram.", 409, "NOT_CONNECTED");
  }
  if (row.clinicId !== clinicId) throw new TemplateError("Conexion no encontrada.", 404, "NOT_FOUND");
  const token = readConnectionToken(row);
  if (!token.ok) throw new TemplateError(token.reason, 409, "TOKEN_UNAVAILABLE");
  return { connection: row, wabaId: row.wabaId, token: token.token };
}

function wrapGraph(error: unknown): never {
  if (error instanceof MetaGraphError) {
    throw new TemplateError(error.message, error.retryable ? 502 : 400, "GRAPH_ERROR");
  }
  throw error;
}

async function auditAuthor(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return user?.email ?? userId;
}

// Cache corto por WABA: la bandeja pide la lista cada vez que se abre el selector.
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; items: PublicTemplate[] }>();

export function clearTemplateCache() {
  cache.clear();
}

export async function listClinicTemplates(clinicId: string, options: { connection?: MetaConnection | null; fresh?: boolean } = {}) {
  const { wabaId, token } = await templateConnection(clinicId, options.connection);
  const hit = cache.get(wabaId);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.items;
  try {
    const items = (await listMessageTemplates(wabaId, token))
      .map(toPublicTemplate)
      .sort((a, b) => a.name.localeCompare(b.name));
    cache.set(wabaId, { at: Date.now(), items });
    return items;
  } catch (error) {
    return wrapGraph(error);
  }
}

// Solo plantillas APROBADAS y con el mismo idioma sirven para enviar.
export async function resolveApprovedTemplate(clinicId: string, connection: MetaConnection, name: string, language: string) {
  const items = await listClinicTemplates(clinicId, { connection });
  const found = items.find((item) => item.name === name && item.language === language);
  if (!found) throw new TemplateError("La plantilla no existe en tu cuenta de WhatsApp.", 404, "TEMPLATE_NOT_FOUND");
  if (found.status !== "APPROVED") {
    throw new TemplateError(`La plantilla esta "${found.statusLabel.toLowerCase()}": solo se pueden enviar plantillas aprobadas.`, 409, "TEMPLATE_NOT_APPROVED");
  }
  return found;
}

export async function createClinicTemplate(clinicId: string, userId: string, input: CreateTemplateInput) {
  // Frena abusos: las creaciones consumen la cuota de la cuenta de la clinica en Meta.
  if (isRateLimited(`tpl-create:${clinicId}`, 10)) {
    throw new TemplateError("Demasiadas plantillas en poco tiempo. Espera un minuto.", 429, "RATE_LIMITED");
  }
  const { wabaId, token } = await templateConnection(clinicId);
  const bodyComponent: Record<string, unknown> = { type: "BODY", text: input.body };
  if (input.examples.length) bodyComponent.example = { body_text: [input.examples] };

  try {
    const created = await createMessageTemplate(wabaId, token, {
      name: input.name,
      category: input.category,
      language: input.language,
      components: [bodyComponent],
    });
    clearTemplateCache();
    await AuditService.log(
      "META_TEMPLATE_CREATE",
      await auditAuthor(userId),
      `sede=${clinicId} plantilla=${input.name} categoria=${input.category} idioma=${input.language} estado=${created.status}`
    );
    return created;
  } catch (error) {
    return wrapGraph(error);
  }
}

// Registro de cada envio con plantilla (sin telefono ni texto del paciente).
export async function auditTemplateSend(clinicId: string, userId: string, templateName: string, conversationId: string) {
  await AuditService.log(
    "META_TEMPLATE_SEND",
    await auditAuthor(userId),
    `sede=${clinicId} plantilla=${templateName} conversacion=${conversationId}`
  );
}
