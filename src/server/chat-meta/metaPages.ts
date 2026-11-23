import { Prisma, type MetaConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/secretBox";
import { AuditService } from "@/server/audit/AuditService";
import { MetaApiError } from "./embeddedSignup";
import { readConnectionToken } from "./metaConnections";
import { requireMetaEnv } from "./metaEnv";
import { MetaGraphError, exchangeCodeForToken, listUserPages, subscribePage, unsubscribePage, type GraphPage } from "./metaGraph";

// Conexion de Facebook Messenger e Instagram (mensajes directos) por sede.
//
// Flujo (Facebook Login for Business con META_PAGES_LOGIN_CONFIG_ID, response_type=code):
//  1. El navegador obtiene un code y llama a POST /api/meta/pages/complete {channel, code}.
//  2. El servidor canjea el code por un token de usuario y lista sus paginas (GET /me/accounts),
//     con la cuenta profesional de Instagram vinculada a cada una.
//  3. Si hay una sola pagina elegible se conecta de inmediato; si hay varias, la conexion queda PENDING
//     (con el token de usuario cifrado) y la interfaz pide elegir: POST /api/meta/pages/select.
//  4. Conectar = suscribir la app a la pagina (POST /{page}/subscribed_apps) y guardar el token de la
//     pagina cifrado. Instagram se gestiona por la pagina vinculada (mismo token).
// El detalle exacto de permisos de Instagram por la pagina vinculada esta marcado NO VERIFICADO en el
// informe 05 (seccion 3): se valida con la primera sede piloto.

export type PageChannel = "MESSENGER" | "INSTAGRAM";

export type PageChoice = { id: string; name: string; instagramUsername: string | null };

async function auditAuthor(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return user?.email ?? userId;
}

function graphMessage(error: unknown) {
  return error instanceof MetaGraphError ? error.message : "No se pudo completar la operacion con Meta.";
}

function eligible(pages: GraphPage[], channel: PageChannel) {
  return channel === "INSTAGRAM" ? pages.filter((page) => page.instagram) : pages;
}

const channelName = (channel: PageChannel) => (channel === "MESSENGER" ? "Facebook Messenger" : "Instagram");

async function finalize(row: MetaConnection, page: GraphPage, channel: PageChannel, userId: string) {
  // Una pagina o cuenta de Instagram solo puede estar conectada en una sede.
  const uniqueWhere = channel === "MESSENGER" ? { pageId: page.id } : { instagramAccountId: page.instagram?.id as string };
  const other = await prisma.metaConnection.findFirst({ where: { ...uniqueWhere, id: { not: row.id } } });
  if (other && other.clinicId !== row.clinicId && other.status === "CONNECTED") {
    throw new MetaApiError(`Esta ${channel === "MESSENGER" ? "pagina" : "cuenta de Instagram"} ya esta conectada a otra sede.`, 409, "ASSET_IN_USE");
  }
  if (other) await prisma.metaConnection.delete({ where: { id: other.id } });

  try {
    await subscribePage(page.id, page.accessToken);
  } catch (error) {
    const failed = await prisma.metaConnection.update({
      where: { id: row.id },
      data: { status: "ERROR", lastError: graphMessage(error).slice(0, 1000), lastErrorAt: new Date(), linkedPageId: page.id, pageName: page.name },
    });
    throw new MetaApiError(`${graphMessage(error)} Vuelve a conectar y acepta todos los permisos que pide Meta.`, 400, "SUBSCRIBE_FAILED").withConnection(failed);
  }

  try {
    const connected = await prisma.metaConnection.update({
      where: { id: row.id },
      data: {
        status: "CONNECTED",
        accessTokenEnc: encryptSecret(page.accessToken),
        tokenExpiresAt: null,
        pageId: channel === "MESSENGER" ? page.id : null,
        instagramAccountId: channel === "INSTAGRAM" ? (page.instagram?.id ?? null) : null,
        instagramUsername: channel === "INSTAGRAM" ? (page.instagram?.username ?? null) : null,
        linkedPageId: page.id,
        pageName: page.name,
        webhookSubscribed: true,
        connectedAt: new Date(),
        disconnectedAt: null,
        connectedByUserId: userId,
        lastError: null,
        lastErrorAt: null,
      },
    });
    await AuditService.log(
      "META_CONNECT",
      await auditAuthor(userId),
      `sede=${row.clinicId} canal=${channel} pagina=${page.id}${page.instagram && channel === "INSTAGRAM" ? ` instagram=${page.instagram.id}` : ""} resultado=CONNECTED`
    );
    return connected;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new MetaApiError("Esta pagina ya esta conectada a otra sede.", 409, "ASSET_IN_USE");
    }
    throw error;
  }
}

export async function completePageConnection(input: { clinicId: string; userId: string; channel: PageChannel; code: string }) {
  const env = requireMetaEnv();

  let userToken: string;
  try {
    ({ accessToken: userToken } = await exchangeCodeForToken({ appId: env.appId, appSecret: env.appSecret, code: input.code }));
  } catch (error) {
    throw new MetaApiError(graphMessage(error), error instanceof MetaGraphError && error.retryable ? 502 : 400, "CODE_EXCHANGE_FAILED");
  }

  let pages: GraphPage[];
  try {
    pages = eligible(await listUserPages(userToken), input.channel);
  } catch (error) {
    throw new MetaApiError(graphMessage(error), 400, "PAGES_ACCESS_DENIED");
  }
  if (pages.length === 0) {
    throw new MetaApiError(
      input.channel === "INSTAGRAM"
        ? "Ninguna pagina autorizada tiene una cuenta profesional de Instagram vinculada. Vinculala en Meta Business Suite y vuelve a conectar."
        : "No autorizaste ninguna pagina de Facebook. Vuelve a conectar y elige la pagina de la clinica.",
      400,
      "NO_PAGES"
    );
  }

  // Una sola fila de trabajo por sede y canal (se reutiliza si quedo pendiente o con error).
  const existing = await prisma.metaConnection.findFirst({
    where: { clinicId: input.clinicId, channel: input.channel, status: { in: ["PENDING", "ERROR", "DISCONNECTED"] } },
    orderBy: { createdAt: "desc" },
  });
  const pendingData = {
    status: "PENDING" as const,
    accessTokenEnc: encryptSecret(userToken),
    connectedByUserId: input.userId,
    lastError: null,
    lastErrorAt: null,
  };
  const row = existing
    ? await prisma.metaConnection.update({ where: { id: existing.id }, data: pendingData })
    : await prisma.metaConnection.create({ data: { clinicId: input.clinicId, channel: input.channel, ...pendingData } });

  if (pages.length > 1) {
    return {
      connection: row,
      needsSelection: true as const,
      pages: pages.map((page) => ({ id: page.id, name: page.name, instagramUsername: page.instagram?.username ?? null })),
    };
  }
  const connection = await finalize(row, pages[0], input.channel, input.userId);
  return { connection, needsSelection: false as const, pages: [] as PageChoice[] };
}

// Segundo paso cuando el usuario administra varias paginas.
export async function selectPage(input: { clinicId: string; userId: string; connectionId: string; pageId: string }) {
  requireMetaEnv();
  if (!/^\d{1,32}$/.test(input.pageId)) throw new MetaApiError("Pagina no valida.", 400, "INVALID_PAGE");
  const row = await prisma.metaConnection.findFirst({ where: { id: input.connectionId, clinicId: input.clinicId, status: "PENDING" } });
  if (!row || (row.channel !== "MESSENGER" && row.channel !== "INSTAGRAM")) {
    throw new MetaApiError("No hay una conexion pendiente. Vuelve a pulsar Conectar.", 404, "NOT_FOUND");
  }
  const token = readConnectionToken(row);
  if (!token.ok) throw new MetaApiError(token.reason, 409, "TOKEN_UNREADABLE");
  let pages: GraphPage[];
  try {
    pages = eligible(await listUserPages(token.token), row.channel);
  } catch (error) {
    throw new MetaApiError(`${graphMessage(error)} Vuelve a pulsar Conectar.`, 400, "PAGES_ACCESS_DENIED");
  }
  const page = pages.find((item) => item.id === input.pageId);
  if (!page) throw new MetaApiError("Esa pagina no esta entre las autorizadas.", 403, "PAGE_NOT_AUTHORIZED");
  return finalize(row, page, row.channel, input.userId);
}

// Desconecta Messenger o Instagram. La app se desuscribe de la pagina solo si ningun otro canal
// conectado de la sede la usa (Messenger e Instagram pueden compartir pagina).
export async function disconnectPageConnection(connection: MetaConnection) {
  let warning: string | null = null;
  const pageId = connection.linkedPageId ?? connection.pageId;
  const token = readConnectionToken(connection);
  if (connection.status === "CONNECTED" && pageId && token.ok) {
    const sibling = await prisma.metaConnection.count({
      where: {
        clinicId: connection.clinicId,
        status: "CONNECTED",
        id: { not: connection.id },
        OR: [{ linkedPageId: pageId }, { pageId }],
      },
    });
    if (sibling === 0) {
      try {
        await unsubscribePage(pageId, token.token);
      } catch (error) {
        warning = graphMessage(error);
      }
    }
  } else if (connection.status === "CONNECTED" && !token.ok) {
    warning = token.reason;
  }
  return warning;
}

export function describeChannel(channel: PageChannel) {
  return channelName(channel);
}
