import type { MetaConnection } from "@prisma/client";
import { cleanNumberLabel, pickDefaultNumber } from "@/lib/meta/channelNumbers";
import { prisma } from "@/lib/prisma";
import { SecretBoxError, decryptSecret } from "@/lib/secretBox";
import type { MetaChannel } from "./inboxTypes";
import type { MetaRouteTarget } from "./metaWebhook";

// Acceso a las conexiones de Meta de cada sede (tabla MetaConnection).

export type MetaRouteMatch = {
  connectionId: string;
  clinicId: string;
  channel: MetaChannel;
  phoneNumberId: string | null;
};

export type MetaRouteResolver = (target: MetaRouteTarget) => Promise<MetaRouteMatch | null>;

// Solo las conexiones CONNECTED reciben eventos. Si el numero esta desconectado o nunca se
// conecto, el evento se ignora: asi una sede nunca ve mensajes de otra.
export const resolveRouteFromDb: MetaRouteResolver = async (target) => {
  const where =
    target.kind === "WHATSAPP"
      ? { phoneNumberId: target.phoneNumberId }
      : target.kind === "MESSENGER"
        ? { pageId: target.pageId }
        : { instagramAccountId: target.accountId };

  const row = await prisma.metaConnection.findFirst({
    where: { ...where, status: "CONNECTED" },
    select: { id: true, clinicId: true, channel: true, phoneNumberId: true, wabaId: true },
  });
  if (!row) return null;

  // Si el evento declara un WABA distinto al guardado para ese numero, no se acepta.
  if (target.kind === "WHATSAPP" && target.wabaId && row.wabaId && target.wabaId !== row.wabaId) return null;
  return { connectionId: row.id, clinicId: row.clinicId, channel: row.channel, phoneNumberId: row.phoneNumberId };
};

export async function touchConnectionEvent(connectionId: string) {
  await prisma.metaConnection
    .update({ where: { id: connectionId }, data: { lastEventAt: new Date() } })
    .catch((error) => {
      console.error("[meta-webhook] no se pudo guardar el ultimo evento", error instanceof Error ? error.message : error);
    });
}

export type TokenResult = { ok: true; token: string } | { ok: false; reason: string };

// Descifra solo cuando hace falta (enviar un mensaje). Nunca lanza: devuelve el motivo para mostrarlo.
export function readConnectionToken(connection: Pick<MetaConnection, "accessTokenEnc">): TokenResult {
  if (!connection.accessTokenEnc) {
    return { ok: false, reason: "La conexion no tiene token guardado. Vuelve a conectar el canal." };
  }
  try {
    const token = decryptSecret(connection.accessTokenEnc);
    return token ? { ok: true, token } : { ok: false, reason: "La conexion no tiene token guardado." };
  } catch (error) {
    if (error instanceof SecretBoxError) return { ok: false, reason: error.message };
    throw error;
  }
}

export async function listClinicConnections(clinicId: string) {
  return prisma.metaConnection.findMany({
    where: { clinicId },
    orderBy: [{ createdAt: "asc" }],
  });
}

export type PublicMetaConnection = {
  id: string;
  label?: string | null;
  isDefault?: boolean;
  monthlyFeeClp?: number;
  channel: MetaChannel;
  status: MetaConnection["status"];
  wabaId: string | null;
  phoneNumberId: string | null;
  businessId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  pageId: string | null;
  pageName: string | null;
  instagramAccountId: string | null;
  instagramUsername: string | null;
  webhookSubscribed: boolean;
  numberRegistered: boolean;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  hasToken: boolean;
  tokenProblem: string | null;
  tokenExpiresAt: string | null;
  /** 2.1: Meta cortó el acceso; la interfaz muestra «Reconectar» con el motivo. */
  revokedAt: string | null;
  revokedReason: string | null;
};

// Vista para la interfaz: sin token ni PIN (solo si hay token y si se puede leer).
export function toPublicConnection(row: MetaConnection): PublicMetaConnection {
  const token = row.accessTokenEnc ? readConnectionToken(row) : null;
  return {
    id: row.id,
    label: row.label,
    isDefault: row.isDefault,
    monthlyFeeClp: row.monthlyFeeClp,
    channel: row.channel,
    status: row.status,
    wabaId: row.wabaId,
    phoneNumberId: row.phoneNumberId,
    businessId: row.businessId,
    displayPhoneNumber: row.displayPhoneNumber,
    verifiedName: row.verifiedName,
    pageId: row.pageId ?? row.linkedPageId,
    pageName: row.pageName,
    instagramAccountId: row.instagramAccountId,
    instagramUsername: row.instagramUsername,
    webhookSubscribed: row.webhookSubscribed,
    numberRegistered: row.numberRegistered,
    connectedAt: row.connectedAt?.toISOString() ?? null,
    lastEventAt: row.lastEventAt?.toISOString() ?? null,
    lastError: row.lastError,
    lastErrorAt: row.lastErrorAt?.toISOString() ?? null,
    hasToken: Boolean(row.accessTokenEnc),
    tokenProblem: token && !token.ok ? token.reason : null,
    tokenExpiresAt: row.tokenExpiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokedReason: row.revokedReason,
  };
}

// Conexion que se usa para responder una conversacion: la del numero que la recibio y, si no
// consta (conversaciones antiguas), la unica conectada de la sede.
export async function findSendingConnection(clinicId: string, channel: MetaChannel, metaThreadId: string | null) {
  // El chat del sitio no usa una conexión de Meta.
  if (channel === "WEB") return null;
  const connections = await prisma.metaConnection.findMany({
    where: { clinicId, channel, status: "CONNECTED" },
    orderBy: { createdAt: "asc" },
  });
  if (metaThreadId) {
    const exact = connections.find(
      (item) => item.phoneNumberId === metaThreadId || item.pageId === metaThreadId || item.instagramAccountId === metaThreadId
    );
    if (exact) return exact;
  }
  // 2.3: sin numero de origen (aviso automatico o conversacion antigua) sale el numero por defecto de la sede.
  return pickDefaultNumber(connections);
}

/** 2.3 · Numero de WhatsApp por defecto de la sede (avisos automaticos). */
export async function findDefaultWhatsAppConnection(clinicId: string) {
  return findSendingConnection(clinicId, "WHATSAPP", null);
}

/** 2.3 · Cambia el nombre de un numero o lo deja como el por defecto de la sede (desmarca los demas del mismo canal). */
export async function setConnectionPreferences(clinicId: string, connectionId: string, input: { label?: unknown; isDefault?: boolean }) {
  const row = await prisma.metaConnection.findFirst({ where: { id: connectionId, clinicId } });
  if (!row) return null;
  return prisma.$transaction(async (tx) => {
    if (input.isDefault === true) {
      await tx.metaConnection.updateMany({ where: { clinicId, channel: row.channel, id: { not: row.id } }, data: { isDefault: false } });
    }
    return tx.metaConnection.update({
      where: { id: row.id },
      data: {
        ...(input.label !== undefined ? { label: cleanNumberLabel(input.label) } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
    });
  });
}

// Conexion de WhatsApp de la sede para consultar o crear plantillas (las plantillas viven en la WABA).
export async function findConnectionForTemplates(clinicId: string) {
  // 2.3: con varios numeros se prefiere el por defecto (las plantillas viven en su WABA).
  const rows = await prisma.metaConnection.findMany({
    where: { clinicId, channel: "WHATSAPP", status: "CONNECTED", wabaId: { not: null } },
    orderBy: { createdAt: "asc" },
  });
  return pickDefaultNumber(rows);
}
