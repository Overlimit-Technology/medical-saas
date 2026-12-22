import { randomInt } from "node:crypto";
import { Prisma, type MetaConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SecretBoxError, decryptSecret, encryptSecret } from "@/lib/secretBox";
import { AuditService } from "@/server/audit/AuditService";
import { requireMetaEnv } from "./metaEnv";
import {
  MetaGraphError,
  exchangeCodeForToken,
  listWabaPhoneNumbers,
  registerPhoneNumber,
  subscribeAppToWaba,
  unsubscribeAppFromWaba,
} from "./metaGraph";
import { readConnectionToken } from "./metaConnections";

// Servidor de Embedded Signup (informe 05, seccion 3): canjea el code, suscribe la app al WABA,
// registra el numero y guarda el token cifrado. Todo aislado por clinicId.

export class MetaApiError extends Error {
  connection?: MetaConnection;

  withConnection(connection: MetaConnection) {
    this.connection = connection;
    return this;
  }

  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

export type CompleteInput = {
  clinicId: string;
  userId: string;
  code: string;
  wabaId: string;
  phoneNumberId: string;
  businessId: string | null;
  // Evento de finalizacion del flujo. Coexistencia (numero que sigue en la app de WhatsApp Business):
  // el informe indica omitir el registro; el nombre exacto del evento NO esta verificado en el informe.
  eventType?: string | null;
};

const COEXISTENCE_EVENT = "FINISH_WHATSAPP_BUSINESS_APP_ONBOARD";

async function auditAuthor(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return user?.email ?? userId;
}

function graphMessage(error: unknown) {
  return error instanceof MetaGraphError ? error.message : "No se pudo completar la operacion con Meta.";
}

async function markError(id: string, message: string) {
  return prisma.metaConnection.update({
    where: { id },
    data: { status: "ERROR", lastError: message.slice(0, 1000), lastErrorAt: new Date() },
  });
}

function newPin() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// Suscribe la app al WABA y registra el numero. Se usa al conectar y al reintentar.
async function activate(connection: MetaConnection, token: string, skipRegister: boolean) {
  let current = connection;

  if (!current.webhookSubscribed || current.status !== "CONNECTED") {
    await subscribeAppToWaba(current.wabaId as string, token);
    current = await prisma.metaConnection.update({ where: { id: current.id }, data: { webhookSubscribed: true } });
  }

  if (!skipRegister && !current.numberRegistered) {
    const stored = current.twoStepPinEnc ? decryptSecret(current.twoStepPinEnc) : null;
    const pin = stored ?? newPin();
    if (!stored) {
      current = await prisma.metaConnection.update({ where: { id: current.id }, data: { twoStepPinEnc: encryptSecret(pin) } });
    }
    await registerPhoneNumber(current.phoneNumberId as string, pin, token);
    current = await prisma.metaConnection.update({ where: { id: current.id }, data: { numberRegistered: true } });
  }
  return current;
}

async function finish(connection: MetaConnection, userId: string, phone: { display?: string; name?: string } | null) {
  return prisma.metaConnection.update({
    where: { id: connection.id },
    data: {
      status: "CONNECTED",
      lastError: null,
      lastErrorAt: null,
      connectedAt: new Date(),
      disconnectedAt: null,
      connectedByUserId: userId,
      ...(phone?.display ? { displayPhoneNumber: phone.display } : {}),
      ...(phone?.name ? { verifiedName: phone.name } : {}),
    },
  });
}

export async function completeEmbeddedSignup(input: CompleteInput) {
  const env = requireMetaEnv();

  const existing = await prisma.metaConnection.findUnique({ where: { phoneNumberId: input.phoneNumberId } });
  if (existing && existing.clinicId !== input.clinicId) {
    if (existing.status === "CONNECTED") {
      throw new MetaApiError("Este numero de WhatsApp ya esta conectado a otra sede.", 409, "PHONE_IN_USE");
    }
    // Una conexion abandonada de otra sede libera el numero.
    await prisma.metaConnection.delete({ where: { id: existing.id } });
  }

  // Idempotente: si ya esta conectado y el token se puede leer, no se vuelve a canjear el code.
  if (
    existing &&
    existing.clinicId === input.clinicId &&
    existing.status === "CONNECTED" &&
    existing.wabaId === input.wabaId &&
    readConnectionToken(existing).ok
  ) {
    return { connection: existing, alreadyConnected: true };
  }

  let token: string;
  let expiresInSeconds: number | null;
  try {
    ({ accessToken: token, expiresInSeconds } = await exchangeCodeForToken({
      appId: env.appId,
      appSecret: env.appSecret,
      code: input.code,
    }));
  } catch (error) {
    if (existing && existing.clinicId === input.clinicId) await markError(existing.id, graphMessage(error));
    throw new MetaApiError(graphMessage(error), error instanceof MetaGraphError && error.retryable ? 502 : 400, "CODE_EXCHANGE_FAILED");
  }

  // El token debe dar acceso real a ese WABA y a ese numero: evita que una sede reclame
  // un phone_number_id ajeno enviando ids falsos junto con un code propio.
  let phone: { display?: string; name?: string } | null = null;
  try {
    const numbers = await listWabaPhoneNumbers(input.wabaId, token);
    const match = numbers.find((item) => item.id === input.phoneNumberId);
    if (!match) {
      throw new MetaApiError("El numero no pertenece a la cuenta de WhatsApp Business autorizada.", 403, "PHONE_NOT_IN_WABA");
    }
    phone = { display: match.display_phone_number, name: match.verified_name };
  } catch (error) {
    if (error instanceof MetaApiError) throw error;
    throw new MetaApiError(graphMessage(error), 400, "WABA_ACCESS_DENIED");
  }

  let connection: MetaConnection;
  try {
    const data = {
      clinicId: input.clinicId,
      channel: "WHATSAPP" as const,
      status: "PENDING" as const,
      wabaId: input.wabaId,
      phoneNumberId: input.phoneNumberId,
      businessId: input.businessId,
      displayPhoneNumber: phone.display ?? null,
      verifiedName: phone.name ?? null,
      accessTokenEnc: encryptSecret(token),
      tokenExpiresAt: expiresInSeconds ? new Date(Date.now() + expiresInSeconds * 1000) : null,
      connectedByUserId: input.userId,
      lastError: null,
      lastErrorAt: null,
    };
    connection = existing && existing.clinicId === input.clinicId
      ? await prisma.metaConnection.update({ where: { id: existing.id }, data: { ...data, webhookSubscribed: false, numberRegistered: false } })
      : await prisma.metaConnection.create({ data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new MetaApiError("Este numero de WhatsApp ya esta conectado a otra sede.", 409, "PHONE_IN_USE");
    }
    throw error;
  }

  try {
    connection = await activate(connection, token, input.eventType === COEXISTENCE_EVENT);
  } catch (error) {
    const failed = await markError(connection.id, graphMessage(error));
    await AuditService.log(
      "META_CONNECT",
      await auditAuthor(input.userId),
      `sede=${input.clinicId} numero=${input.phoneNumberId} resultado=ERROR`
    );
    throw new MetaApiError(
      `${graphMessage(error)} La conexión quedó con error: puedes reintentar desde Configuración › Conectar WhatsApp e Instagram.`,
      error instanceof MetaGraphError && error.retryable ? 502 : 400,
      "ACTIVATION_FAILED"
    ).withConnection(failed);
  }

  const connected = await finish(connection, input.userId, phone);
  await AuditService.log(
    "META_CONNECT",
    await auditAuthor(input.userId),
    `sede=${input.clinicId} numero=${input.phoneNumberId} waba=${input.wabaId} resultado=CONNECTED`
  );
  return { connection: connected, alreadyConnected: false };
}

// Reintenta la suscripcion y el registro con el token ya guardado (sin pedir otro code).
export async function retryConnection(clinicId: string, userId: string, connectionId: string) {
  requireMetaEnv();
  const connection = await prisma.metaConnection.findFirst({ where: { id: connectionId, clinicId } });
  if (!connection) throw new MetaApiError("Conexion no encontrada.", 404, "NOT_FOUND");
  if (connection.status === "DISCONNECTED") {
    throw new MetaApiError("La conexion esta desconectada: vuelve a pulsar \"Conectar WhatsApp\".", 409, "DISCONNECTED");
  }

  const token = readConnectionToken(connection);
  if (!token.ok) throw new MetaApiError(token.reason, 409, "TOKEN_UNREADABLE");

  try {
    const numbers = await listWabaPhoneNumbers(connection.wabaId as string, token.token);
    const match = numbers.find((item) => item.id === connection.phoneNumberId);
    if (!match) throw new MetaApiError("El numero ya no pertenece a la cuenta autorizada.", 403, "PHONE_NOT_IN_WABA");
    const activated = await activate(connection, token.token, false);
    const connected = await finish(activated, userId, { display: match.display_phone_number, name: match.verified_name });
    return connected;
  } catch (error) {
    const message = error instanceof MetaApiError ? error.message : graphMessage(error);
    const failed = await markError(connection.id, message);
    throw new MetaApiError(message, error instanceof MetaApiError ? error.status : 502, "RETRY_FAILED").withConnection(failed);
  }
}

export async function disconnectConnection(clinicId: string, userId: string, connectionId?: string | null) {
  const connection = await prisma.metaConnection.findFirst({
    where: connectionId ? { id: connectionId, clinicId } : { clinicId, status: { not: "DISCONNECTED" } },
    orderBy: { createdAt: "asc" },
  });
  if (!connection) throw new MetaApiError("No hay una conexion para desconectar.", 404, "NOT_FOUND");

  let warning: string | null = null;
  const token = readConnectionToken(connection);
  if (connection.channel !== "WHATSAPP") {
    // Messenger e Instagram: desuscribe la pagina (si ningun otro canal de la sede la usa).
    const { disconnectPageConnection } = await import("./metaPages");
    warning = await disconnectPageConnection(connection);
  } else if (token.ok && connection.wabaId) {
    // Si otro numero de la misma sede comparte el WABA, la app debe seguir suscrita.
    const sibling = await prisma.metaConnection.count({
      where: { clinicId, wabaId: connection.wabaId, status: "CONNECTED", id: { not: connection.id } },
    });
    if (sibling === 0) {
      try {
        await unsubscribeAppFromWaba(connection.wabaId, token.token);
      } catch (error) {
        // Token ya revocado o cuenta eliminada: se desconecta igual de nuestro lado.
        warning = graphMessage(error);
      }
    }
  } else if (!token.ok) {
    warning = token.reason;
  }

  const updated = await prisma.metaConnection.update({
    where: { id: connection.id },
    data: {
      status: "DISCONNECTED",
      accessTokenEnc: null,
      twoStepPinEnc: null,
      tokenExpiresAt: null,
      webhookSubscribed: false,
      numberRegistered: false,
      disconnectedAt: new Date(),
      lastError: null,
      lastErrorAt: null,
    },
  });
  await AuditService.log(
    "META_DISCONNECT",
    await auditAuthor(userId),
    `sede=${clinicId} canal=${connection.channel} activo=${connection.phoneNumberId ?? connection.pageId ?? connection.instagramAccountId ?? "-"}${warning ? " aviso=desuscripcion-fallida" : ""}`
  );
  return { connection: updated, warning };
}

// Errores de cifrado se muestran tal cual (son accionables); el resto no se detalla.
export function describeUnexpected(error: unknown) {
  if (error instanceof SecretBoxError) return error.message;
  return null;
}
