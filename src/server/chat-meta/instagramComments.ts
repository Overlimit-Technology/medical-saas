/**
 * Comentarios de Instagram -> DM privado (y respuesta pública opcional).
 * Adaptado de OpenReply (MIT). En vez de cola Redis + worker, se responde dentro del mismo
 * webhook: la deduplicación por commentId (índice único) hace seguro que Meta reintente.
 *
 * Requisitos de Meta (ver docs/CRM-COMENTARIOS-INSTAGRAM.md):
 * - Permiso instagram_manage_comments en la configuración de Facebook Login (META_PAGES_LOGIN_CONFIG_ID).
 * - Campo "comments" suscrito en el webhook del objeto Instagram de la app.
 * NO VERIFICADO contra Meta real: la forma de la respuesta privada con token de página.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  parseCommentRepliesConfig,
  pickCampaign,
  pickPublicReply,
  renderTemplate,
  type CommentRepliesConfig,
} from "@/lib/chat/commentReplies";
import { graphRequest, MetaGraphError } from "./metaGraph";
import { readConnectionToken, resolveRouteFromDb, type MetaRouteResolver } from "./metaConnections";
import { asMetaId } from "./metaWebhook";

export type InstagramCommentEvent = {
  accountId: string;
  commentId: string;
  text: string;
  commenterId: string;
  commenterUsername: string | null;
  /** Publicación comentada y, si fue en un anuncio, la publicación original. */
  mediaIds: string[];
};

type Json = Record<string, unknown>;
const rec = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.map(rec).filter((x): x is Json => x !== null) : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Lee los cambios "comments" del objeto instagram. Ignora los comentarios de la propia cuenta. */
export function parseInstagramComments(payload: Json): InstagramCommentEvent[] {
  if (payload.object !== "instagram") return [];
  const events: InstagramCommentEvent[] = [];
  for (const entry of arr(payload.entry)) {
    const accountId = asMetaId(entry.id);
    if (!accountId) continue;
    for (const change of arr(entry.changes)) {
      if (change.field !== "comments") continue;
      const value = rec(change.value);
      if (!value) continue;
      const media = rec(value.media);
      const commentId = asMetaId(value.id ?? value.comment_id);
      const mediaId = asMetaId(media?.id ?? value.media_id);
      const from = rec(value.from);
      const commenterId = asMetaId(from?.id);
      if (!commentId || !mediaId || !commenterId) continue;
      // Meta rechaza un DM a uno mismo: los comentarios (y respuestas) de la cuenta se saltan.
      if (commenterId === accountId) continue;
      const original = asMetaId(media?.original_media_id);
      const username = text(from?.username).trim().slice(0, 60) || null;
      events.push({
        accountId,
        commentId,
        text: text(value.text).slice(0, 2200),
        commenterId,
        commenterUsername: username,
        mediaIds: original && original !== mediaId ? [mediaId, original] : [mediaId],
      });
    }
  }
  return events;
}

// ---------- Graph API ----------

/** Respuesta privada: el primer DM a quien comentó (Private Replies API, 7 días desde el comentario). */
export async function sendInstagramPrivateReply(input: { token: string; commentId: string; text: string }) {
  const data = await graphRequest<{ message_id?: string }>("me/messages", {
    token: input.token,
    method: "POST",
    body: { recipient: { comment_id: input.commentId }, message: { text: input.text } },
  });
  return data.message_id ?? null;
}

/** Comentario público bajo el comentario original. */
export async function replyToInstagramComment(input: { token: string; commentId: string; text: string }) {
  const data = await graphRequest<{ id?: string }>(`${input.commentId}/replies`, {
    token: input.token,
    method: "POST",
    body: { message: input.text },
  });
  return data.id ?? null;
}

/** Últimas publicaciones de la cuenta, para elegirlas en la interfaz. */
export async function listInstagramMedia(input: { token: string; accountId: string }) {
  const data = await graphRequest<{
    data?: Array<{ id?: string; caption?: string; media_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp?: string }>;
  }>(`${input.accountId}/media`, {
    token: input.token,
    query: { fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp", limit: "24" },
  });
  return (data.data ?? [])
    .filter((m) => m.id && /^\d{1,32}$/.test(m.id))
    .map((m) => ({
      id: m.id as string,
      caption: (m.caption ?? "").slice(0, 140),
      type: m.media_type ?? "IMAGE",
      // Los videos y reels no traen media_url de imagen: se usa la miniatura.
      thumbnail: (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url) ?? m.thumbnail_url ?? null,
      permalink: m.permalink ?? null,
      timestamp: m.timestamp ?? null,
    }));
}

// ---------- Procesamiento ----------

export type CommentReplyStatus = "SENT" | "PARTIAL" | "FAILED" | "SKIPPED_LIMIT";

export type CommentDeps = {
  resolveRoute: MetaRouteResolver;
  loadConfig: (clinicId: string) => Promise<CommentRepliesConfig>;
  /** Reserva el comentario. null si ya se había procesado (reintento de Meta u otra instancia). */
  claim: (row: { clinicId: string; connectionId: string; campaignId: string; commentId: string; mediaId: string; commenterId: string; commenterUsername: string | null; matchedKeyword: string }) => Promise<string | null>;
  finish: (id: string, data: { status: CommentReplyStatus; dmSent: boolean; publicSent: boolean; error: string | null }) => Promise<void>;
  sentLastHour: (clinicId: string) => Promise<number>;
  loadToken: (connectionId: string) => Promise<{ ok: true; token: string } | { ok: false; reason: string }>;
  sendPrivate: typeof sendInstagramPrivateReply;
  sendPublic: typeof replyToInstagramComment;
};

export const defaultCommentDeps: CommentDeps = {
  resolveRoute: resolveRouteFromDb,
  async loadConfig(clinicId) {
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { instagramCommentReplies: true } });
    return parseCommentRepliesConfig(s?.instagramCommentReplies);
  },
  async claim(row) {
    try {
      const created = await prisma.instagramCommentReply.create({ data: { ...row, status: "PROCESSING" }, select: { id: true } });
      return created.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    }
  },
  async finish(id, data) {
    await prisma.instagramCommentReply.update({ where: { id }, data });
  },
  async sentLastHour(clinicId) {
    return prisma.instagramCommentReply.count({
      where: { clinicId, dmSent: true, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    });
  },
  async loadToken(connectionId) {
    const row = await prisma.metaConnection.findUnique({ where: { id: connectionId }, select: { accessTokenEnc: true } });
    return row ? readConnectionToken(row) : { ok: false, reason: "La conexión de Instagram ya no existe." };
  },
  sendPrivate: sendInstagramPrivateReply,
  sendPublic: replyToInstagramComment,
};

export type CommentResult = { comments: number; matched: number; sent: number; skipped: number; failed: number };

function errorText(error: unknown) {
  return (error instanceof MetaGraphError || error instanceof Error ? error.message : "Error desconocido.").slice(0, 300);
}

/**
 * Se llama desde processMetaWebhook con el payload ya validado (firma). Nunca lanza: un fallo
 * queda registrado en la fila y no hace que Meta reintente (la fila ya reservó el comentario).
 */
export async function processInstagramComments(payload: Json, deps: CommentDeps = defaultCommentDeps): Promise<CommentResult> {
  const events = parseInstagramComments(payload);
  const result: CommentResult = { comments: events.length, matched: 0, sent: 0, skipped: 0, failed: 0 };
  const configs = new Map<string, CommentRepliesConfig>();

  for (const event of events) {
    try {
      const route = await deps.resolveRoute({ kind: "INSTAGRAM", accountId: event.accountId });
      if (!route) continue;
      if (!configs.has(route.clinicId)) configs.set(route.clinicId, await deps.loadConfig(route.clinicId));
      const config = configs.get(route.clinicId)!;

      const match = pickCampaign(event.text, event.mediaIds, config);
      if (!match) continue; // Sin coincidencia no se guarda nada (mínimo de datos).
      result.matched += 1;

      const id = await deps.claim({
        clinicId: route.clinicId,
        connectionId: route.connectionId,
        campaignId: match.campaign.id,
        commentId: event.commentId,
        mediaId: event.mediaIds[0],
        commenterId: event.commenterId,
        commenterUsername: event.commenterUsername,
        matchedKeyword: match.keyword.slice(0, 60),
      });
      if (!id) {
        result.skipped += 1;
        continue;
      }

      if ((await deps.sentLastHour(route.clinicId)) >= config.hourlyLimit) {
        await deps.finish(id, { status: "SKIPPED_LIMIT", dmSent: false, publicSent: false, error: `Se alcanzó el tope de ${config.hourlyLimit} por hora.` });
        result.skipped += 1;
        continue;
      }

      const token = await deps.loadToken(route.connectionId);
      if (!token.ok) {
        await deps.finish(id, { status: "FAILED", dmSent: false, publicSent: false, error: token.reason });
        result.failed += 1;
        continue;
      }

      let dmSent = false;
      let publicSent = false;
      const errors: string[] = [];
      try {
        await deps.sendPrivate({ token: token.token, commentId: event.commentId, text: renderTemplate(match.campaign.dmText, event.commenterUsername) });
        dmSent = true;
      } catch (error) {
        errors.push(`DM: ${errorText(error)}`);
      }
      const publicText = pickPublicReply(match.campaign.publicReplies, event.commentId);
      if (publicText) {
        try {
          await deps.sendPublic({ token: token.token, commentId: event.commentId, text: renderTemplate(publicText, event.commenterUsername) });
          publicSent = true;
        } catch (error) {
          errors.push(`Comentario: ${errorText(error)}`);
        }
      }

      const status: CommentReplyStatus = dmSent && (publicSent || !publicText) ? "SENT" : dmSent || publicSent ? "PARTIAL" : "FAILED";
      await deps.finish(id, { status, dmSent, publicSent, error: errors.length ? errors.join(" · ").slice(0, 500) : null });
      if (status === "FAILED") result.failed += 1;
      else result.sent += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] comentario de Instagram", errorText(error));
    }
  }
  return result;
}
