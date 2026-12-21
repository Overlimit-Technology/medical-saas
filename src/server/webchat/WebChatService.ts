import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { dispatchAutoReply } from "@/server/chat-meta/autoReplyDispatch";
import { maybeAssistantReply } from "./webChatAssistant";
import { WEBCHAT_LIMITS, cleanText, isHexColor, normalizeOrigins } from "@/lib/webchat/webChatRules";

// Chat del sitio web de la clínica: configuración por sede y visitantes. Los mensajes viven en la bandeja
// de Mensajes (canal WEB); aquí no se guarda ningún mensaje.

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newKey = () => randomBytes(12).toString("base64url");

export type WebChatSettingsView = {
  enabled: boolean;
  publicKey: string;
  title: string;
  greeting: string;
  color: string;
  allowedOrigins: string[];
  aiAssistant: boolean;
  updatedAt: string;
};

export type WebChatSettingsInput = {
  enabled?: boolean;
  title?: string;
  greeting?: string;
  color?: string;
  allowedOrigins?: string[];
  aiAssistant?: boolean;
};

function view(row: { enabled: boolean; publicKey: string; title: string; greeting: string; color: string; allowedOrigins: unknown; aiAssistant: boolean; updatedAt: Date }): WebChatSettingsView {
  return {
    enabled: row.enabled,
    publicKey: row.publicKey,
    title: row.title,
    greeting: row.greeting,
    color: row.color,
    allowedOrigins: normalizeOrigins(row.allowedOrigins),
    aiAssistant: row.aiAssistant,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class WebChatError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "WebChatError";
  }
}

export class WebChatService {
  /** Configuración de la sede; la primera vez se crea apagada con una clave nueva. */
  static async getSettings(clinicId: string): Promise<WebChatSettingsView> {
    // Dos pantallas abiertas a la vez pueden crearla en paralelo: si la otra ganó, se lee la suya.
    const row = await prisma.webChatSettings
      .upsert({ where: { clinicId }, create: { clinicId, publicKey: newKey() }, update: {} })
      .catch(async (error: unknown) => {
        if ((error as { code?: string })?.code !== "P2002") throw error;
        return prisma.webChatSettings.findUniqueOrThrow({ where: { clinicId } });
      });
    return view(row);
  }

  static async updateSettings(clinicId: string, userId: string, input: WebChatSettingsInput): Promise<WebChatSettingsView> {
    await WebChatService.getSettings(clinicId);
    const data: Record<string, unknown> = { updatedById: userId };
    if (typeof input.enabled === "boolean") data.enabled = input.enabled;
    if (input.title !== undefined) {
      const title = cleanText(input.title, WEBCHAT_LIMITS.title);
      if (!title) throw new WebChatError("El título no puede quedar vacío.", 400);
      data.title = title;
    }
    if (input.greeting !== undefined) {
      const greeting = cleanText(input.greeting, WEBCHAT_LIMITS.greeting);
      if (!greeting) throw new WebChatError("El saludo no puede quedar vacío.", 400);
      data.greeting = greeting;
    }
    if (input.color !== undefined) {
      if (!isHexColor(input.color)) throw new WebChatError("Elige un color válido.", 400);
      data.color = input.color;
    }
    if (input.allowedOrigins !== undefined) data.allowedOrigins = normalizeOrigins(input.allowedOrigins);
    if (typeof input.aiAssistant === "boolean") data.aiAssistant = input.aiAssistant;
    const row = await prisma.webChatSettings.update({ where: { clinicId }, data });
    if (typeof input.enabled === "boolean") {
      await AuditService.record({
        clinicId,
        actorId: userId,
        module: "configuracion",
        action: input.enabled ? "webchat.enable" : "webchat.disable",
        summary: input.enabled ? "Activó el chat del sitio web" : "Apagó el chat del sitio web",
        entityType: "WebChatSettings",
        entityId: clinicId,
      });
    }
    if (typeof input.aiAssistant === "boolean") {
      await AuditService.record({
        clinicId,
        actorId: userId,
        module: "configuracion",
        action: input.aiAssistant ? "webchat.ai.enable" : "webchat.ai.disable",
        summary: input.aiAssistant ? "Encendió el asistente IA del chat del sitio" : "Apagó el asistente IA del chat del sitio",
        entityType: "WebChatSettings",
        entityId: clinicId,
      });
    }
    return view(row);
  }

  /** Nueva clave: el script anterior deja de funcionar (por ejemplo, si se copió en un sitio que no es de la clínica). */
  static async regenerateKey(clinicId: string, userId: string): Promise<WebChatSettingsView> {
    await WebChatService.getSettings(clinicId);
    const row = await prisma.webChatSettings.update({ where: { clinicId }, data: { publicKey: newKey(), updatedById: userId } });
    await AuditService.record({
      clinicId,
      actorId: userId,
      module: "configuracion",
      action: "webchat.rotate_key",
      summary: "Cambió la clave del chat del sitio web",
      entityType: "WebChatSettings",
      entityId: clinicId,
      security: true,
    });
    return view(row);
  }

  /** Configuración pública por clave: solo si el chat está activo y la sede también. */
  static async publicConfig(publicKey: string) {
    const key = publicKey.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    if (!key) return null;
    const row = await prisma.webChatSettings.findUnique({
      where: { publicKey: key },
      include: { clinic: { select: { name: true, isActive: true } } },
    });
    if (!row || !row.enabled || !row.clinic.isActive) return null;
    return {
      clinicId: row.clinicId,
      clinicName: row.clinic.name,
      title: row.title,
      greeting: row.greeting,
      color: row.color,
      allowedOrigins: normalizeOrigins(row.allowedOrigins),
    };
  }

  /** Abre el chat de un visitante. Devuelve el token que guarda su navegador (en la base queda solo el hash). */
  static async startVisitor(clinicId: string, data: { name: string; email: string | null; phone: string | null }, ip: string | null) {
    const token = randomBytes(32).toString("base64url");
    const visitor = await prisma.webChatVisitor.create({
      data: {
        clinicId,
        tokenHash: hashToken(token),
        displayName: data.name,
        email: data.email,
        phone: data.phone,
        consentAt: new Date(),
        consentIp: ip,
      },
      select: { id: true, displayName: true },
    });
    return { token, visitor };
  }

  static async visitorFromToken(clinicId: string, token: unknown) {
    if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
    const visitor = await prisma.webChatVisitor.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!visitor || visitor.clinicId !== clinicId) return null;
    // lastSeenAt sirve para saber si el visitante sigue ahí; se actualiza como mucho una vez por minuto.
    if (Date.now() - visitor.lastSeenAt.getTime() > 60_000) {
      await prisma.webChatVisitor.update({ where: { id: visitor.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    }
    return visitor;
  }

  static async postVisitorMessage(clinicId: string, visitor: { id: string; displayName: string; email: string | null; phone: string | null }, rawText: unknown) {
    const text = cleanText(rawText, WEBCHAT_LIMITS.text);
    if (!text) throw new WebChatError("Escribe un mensaje.", 400);
    const saved = await MetaChatService.ingestWebMessage({ clinicId, visitorId: visitor.id, displayName: visitor.displayName, email: visitor.email, phone: visitor.phone, text });
    // Las respuestas automáticas de la bandeja (palabras clave y fuera de horario) también valen para el sitio.
    const autoReplied = await dispatchAutoReply(clinicId, saved.conversationId, text).catch((error) => {
      console.error("[webchat] respuesta automática", error instanceof Error ? error.message : error);
      return false;
    });
    // F-069: si no hubo respuesta automática, contesta el asistente de reservas (si la sede lo encendió).
    if (!autoReplied) {
      await maybeAssistantReply({ clinicId, conversationId: saved.conversationId, visitor }).catch((error) =>
        console.error("[webchat] asistente IA", error instanceof Error ? error.message : error)
      );
    }
    return MetaChatService.webVisitorMessages(clinicId, visitor.id, null);
  }

  static async visitorMessages(clinicId: string, visitorId: string, after: Date | null) {
    return MetaChatService.webVisitorMessages(clinicId, visitorId, after);
  }
}
