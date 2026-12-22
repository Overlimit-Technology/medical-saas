import { prisma } from "@/lib/prisma";
import { isRevokedTokenError, REVOKED_TOKEN_REASON } from "@/lib/meta/revocation";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";
import { MetaGraphError } from "./metaGraph";

const CHANNEL_LABEL = { WHATSAPP: "WhatsApp", MESSENGER: "Messenger", INSTAGRAM: "Instagram" } as const;

type Row = { id: string; clinicId: string; channel: keyof typeof CHANNEL_LABEL; displayPhoneNumber: string | null; pageName: string | null; instagramUsername: string | null };

function assetName(row: Row) {
  return row.displayPhoneNumber ?? (row.instagramUsername ? `@${row.instagramUsername}` : null) ?? row.pageName ?? "";
}

/**
 * 2.1 (a) · Marca las conexiones como desconectadas por Meta y avisa a los administradores de la sede
 * (alerta interna y correo, una vez por conexión y día). No borra el token: al reconectar se reemplaza.
 */
export async function revokeConnections(where: { id?: string; wabaId?: string }, reason: string, now = new Date()): Promise<number> {
  if (!where.id && !where.wabaId) return 0;
  const rows = (await prisma.metaConnection.findMany({
    where: { ...(where.id ? { id: where.id } : {}), ...(where.wabaId ? { wabaId: where.wabaId } : {}), status: { not: "DISCONNECTED" } },
    select: { id: true, clinicId: true, channel: true, displayPhoneNumber: true, pageName: true, instagramUsername: true },
  })) as Row[];
  for (const row of rows) {
    const updated = await prisma.metaConnection.updateMany({
      where: { id: row.id, status: { not: "DISCONNECTED" } },
      data: { status: "DISCONNECTED", disconnectedAt: now, revokedAt: now, revokedReason: reason.slice(0, 300), lastError: reason.slice(0, 300), lastErrorAt: now },
    });
    if (!updated.count) continue;
    const label = CHANNEL_LABEL[row.channel];
    const name = assetName(row);
    await notifyClinicAdmins({
      clinicId: row.clinicId,
      title: `${label} se desconectó`,
      message: `${label}${name ? ` (${name})` : ""} dejó de estar conectado. ${reason} Mientras tanto no llegan ni salen mensajes por este canal. Entra a Configuración › Conectar WhatsApp e Instagram y presiona «Reconectar».`,
      dedupeKey: `meta-revoked:${row.id}:${now.toISOString().slice(0, 10)}`,
      referenceType: "META_CONNECTION",
      referenceId: row.id,
      href: "/configuracion/conexiones",
    });
  }
  return rows.length;
}

/** Envuelve un envío: si Meta responde que el token ya no sirve, marca la conexión y vuelve a lanzar el error. */
export async function withRevocationCheck<T>(connectionId: string | null | undefined, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (connectionId && error instanceof MetaGraphError && isRevokedTokenError(error)) {
      await revokeConnections({ id: connectionId }, REVOKED_TOKEN_REASON).catch(() => 0);
    }
    throw error;
  }
}
