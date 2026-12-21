import { MessagingService } from "@/server/messaging/MessagingService";
import { applyQualityEvent, applyTemplateStatusEvent } from "@/server/messaging/templates";
import { MetaChatService } from "./MetaChatService";
import {
  readConnectionToken,
  resolveRouteFromDb,
  touchConnectionEvent,
  type MetaRouteMatch,
  type MetaRouteResolver,
} from "./metaConnections";
import { fetchInstagramProfile, fetchMessengerProfile, type MetaContactProfile } from "./metaGraph";
import { parseLeadgen, parseMetaWebhook, type InboundMetaEvent, type MetaLeadgenEvent, type MetaRouteTarget } from "./metaWebhook";
import { prisma } from "@/lib/prisma";
import { dispatchAutoReply } from "./autoReplyDispatch";
import { processInstagramComments, type CommentResult } from "./instagramComments";
import { revocationReasonForEvent } from "@/lib/meta/revocation";
import { revokeConnections } from "./connectionRevocation";

const DEFAULT_NAMES = {
  WHATSAPP: "Contacto WhatsApp",
  MESSENGER: "Contacto Messenger",
  INSTAGRAM: "Contacto Instagram",
  WEB: "Visitante del sitio",
} as const;

export type ProcessResult = {
  ingested: number;
  duplicates: number;
  statuses: number;
  // Eventos de numeros, paginas o cuentas que no estan conectados a ninguna sede.
  ignored: number;
  // Errores al guardar: el webhook responde 500 para que Meta reintente (la deduplicacion lo permite).
  failed: number;
};

function targetKey(target: MetaRouteTarget) {
  if (target.kind === "WHATSAPP") return `wa:${target.phoneNumberId}`;
  if (target.kind === "MESSENGER") return `pg:${target.pageId}`;
  return `ig:${target.accountId}`;
}

// Messenger e Instagram no mandan el nombre del contacto: se consulta una sola vez, con un
// limite corto de tiempo, y solo si la conversacion es nueva. Si falla, nombre generico.
async function lookupProfile(route: MetaRouteMatch, event: InboundMetaEvent) {
  if (event.channel === "WHATSAPP") return null;
  try {
    const connection = await prisma.metaConnection.findUnique({ where: { id: route.connectionId } });
    const token = connection ? readConnectionToken(connection) : null;
    if (!token?.ok) return null;
    return event.channel === "MESSENGER"
      ? await fetchMessengerProfile(token.token, event.externalUserId)
      : await fetchInstagramProfile(token.token, event.externalUserId);
  } catch (error) {
    console.warn("[meta-webhook] no se pudo leer el perfil del contacto", {
      clinicId: route.clinicId,
      channel: event.channel,
      error: error instanceof Error ? error.message : error,
    });
    return null;
  }
}

// Enruta cada evento a su sede por el ID del activo (numero, pagina, cuenta de Instagram).
// Los eventos de activos no conectados se descartan sin guardar nada.
/** 2.2: atiende un botón de recordatorio y responde al paciente. Devuelve true si el botón era de una cita. */
export type ButtonHandler = (input: { clinicId: string; conversationId: string; fromPhone: string | null; payload: string }) => Promise<boolean>;

const defaultButtonHandler: ButtonHandler = async (input) => {
  const { handleReminderButton } = await import("@/server/messaging/reminderButtonHandler");
  const reply = await handleReminderButton({ clinicId: input.clinicId, fromPhone: input.fromPhone, payload: input.payload });
  if (reply === null) return false;
  await MetaChatService.sendAutoReply({ clinicId: input.clinicId, conversationId: input.conversationId, text: reply, senderLabel: "Respuesta a botón de cita" });
  return true;
};

const defaultLeadgenHandler = async (events: MetaLeadgenEvent[]) => {
  const { processLeadgenEvents } = await import("@/server/crm/leadAds/LeadAdsService");
  return processLeadgenEvents(events);
};

export async function processMetaWebhook(
  payload: Record<string, unknown>,
  resolveRoute: MetaRouteResolver = resolveRouteFromDb,
  touch: (connectionId: string) => Promise<void> = touchConnectionEvent,
  autoReply: (clinicId: string, conversationId: string, text: string) => Promise<unknown> = dispatchAutoReply,
  comments: (payload: Record<string, unknown>) => Promise<CommentResult> = (p) => processInstagramComments(p),
  revoke: (wabaId: string, reason: string) => Promise<number> = (wabaId, reason) => revokeConnections({ wabaId }, reason),
  buttons: ButtonHandler = defaultButtonHandler,
  leadgen: (events: MetaLeadgenEvent[]) => Promise<Array<{ outcome: string }>> = defaultLeadgenHandler
): Promise<ProcessResult> {
  const { inbound, statuses, receipts, accountEvents, templateEvents, qualityEvents } = parseMetaWebhook(payload);
  const result: ProcessResult = { ingested: 0, duplicates: 0, statuses: 0, ignored: 0, failed: 0 };

  const routes = new Map<string, MetaRouteMatch | null>();
  const resolve = async (target: MetaRouteTarget) => {
    const key = targetKey(target);
    if (!routes.has(key)) routes.set(key, await resolveRoute(target));
    return routes.get(key) ?? null;
  };
  const touched = new Set<string>();

  for (const event of inbound) {
    try {
      const route = await resolve(event.target);
      if (!route) {
        result.ignored += 1;
        continue;
      }
      touched.add(route.connectionId);

      let displayName = event.displayName;
      let profile: MetaContactProfile | null = null;
      if (!displayName) {
        const existing = await MetaChatService.findContact(route.clinicId, event.channel, event.externalUserId);
        if (existing) {
          displayName = existing.displayName;
        } else {
          profile = await lookupProfile(route, event);
          displayName = profile?.displayName ?? null;
        }
      }

      const saved = await MetaChatService.ingestInboundMessage({
        clinicId: route.clinicId,
        channel: event.channel,
        externalUserId: event.externalUserId,
        displayName: displayName ?? DEFAULT_NAMES[event.channel],
        phone: event.phone ?? undefined,
        username: profile?.username ?? undefined,
        avatarUrl: profile?.avatarUrl ?? undefined,
        text: event.text,
        media: event.media ?? null,
        occurredAt: event.occurredAt,
        externalMessageId: event.externalMessageId,
        metaThreadId: event.metaThreadId,
        metaAccountId: event.metaAccountId,
        rawPayload: event.raw,
      });
      if (saved.duplicate) result.duplicates += 1;
      else {
        result.ingested += 1;
        // 2.2: «Confirmar»/«Cancelar» del recordatorio. Si fue un botón de cita, no se manda además la respuesta automática.
        const handled = event.buttonPayload
          ? await buttons({ clinicId: route.clinicId, conversationId: saved.item.conversationId, fromPhone: event.phone, payload: event.buttonPayload }).catch((error) => {
              console.error("[meta-webhook] boton de recordatorio", error instanceof Error ? error.message : error);
              return false;
            })
          : false;
        if (event.text && !handled) {
          await autoReply(route.clinicId, saved.item.conversationId, event.text).catch((error) =>
            console.error("[meta-webhook] respuesta automática", error instanceof Error ? error.message : error)
          );
        }
      }
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] error guardando un mensaje", error instanceof Error ? error.message : error);
    }
  }

  for (const status of statuses) {
    try {
      const route = await resolve(status.target);
      if (!route) {
        result.ignored += 1;
        continue;
      }
      touched.add(route.connectionId);
      // PS12: estados de los envíos del servicio de mensajería (recordatorios, ofertas…). Va primero y aparte:
      // si el mensaje no es de la bandeja, la bandeja no lo conoce.
      if (status.status === "SENT" || status.status === "DELIVERED" || status.status === "READ" || status.status === "FAILED") {
        try {
          await MessagingService.applyProviderStatus({ providerMessageId: status.externalMessageId, status: status.status, errorMessage: status.errorMessage });
        } catch (error) {
          console.error("[meta-webhook] error aplicando un estado de envío", error instanceof Error ? error.message : error);
        }
      }
      await MetaChatService.applyDeliveryStatus({
        clinicId: route.clinicId,
        externalMessageId: status.externalMessageId,
        status: status.status,
        errorMessage: status.errorMessage,
      });
      result.statuses += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] error aplicando un estado", error instanceof Error ? error.message : error);
    }
  }

  // Acuses de Messenger/Instagram: por id de mensaje o, si solo viene la marca de tiempo, a todo lo anterior.
  for (const receipt of receipts) {
    try {
      const route = await resolve(receipt.target);
      if (!route) {
        result.ignored += 1;
        continue;
      }
      touched.add(route.connectionId);
      for (const mid of receipt.mids) {
        await MetaChatService.applyDeliveryStatus({ clinicId: route.clinicId, externalMessageId: mid, status: receipt.status, errorMessage: null });
      }
      if (receipt.watermark) {
        await MetaChatService.applyReadWatermark({
          clinicId: route.clinicId,
          channel: receipt.channel,
          externalUserId: receipt.externalUserId,
          watermark: receipt.watermark,
          status: receipt.status,
        });
      }
      result.statuses += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] error aplicando un acuse", error instanceof Error ? error.message : error);
    }
  }

  for (const event of templateEvents) {
    try {
      await applyTemplateStatusEvent(event);
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] error aplicando el estado de una plantilla", error instanceof Error ? error.message : error);
    }
  }
  for (const event of qualityEvents) {
    try {
      await applyQualityEvent(event);
    } catch (error) {
      result.failed += 1;
      console.error("[meta-webhook] error aplicando la calidad del número", error instanceof Error ? error.message : error);
    }
  }

  for (const event of accountEvents) {
    // Sin datos personales: solo el tipo de evento y la cuenta.
    console.info("[meta-webhook] account_update", { event: event.event, wabaId: event.wabaId });
    // 2.1: si el evento corta el acceso (socio quitado, cuenta eliminada…), la conexión queda desconectada y se avisa.
    const reason = revocationReasonForEvent(event.event);
    if (reason && event.wabaId) {
      try {
        await revoke(event.wabaId, reason);
      } catch (error) {
        result.failed += 1;
        console.error("[meta-webhook] error marcando la desconexión", error instanceof Error ? error.message : error);
      }
    }
  }

  // 2.7: Lead Ads. Cada lead se guarda una vez por leadgen_id; los fallos quedan en MetaLeadIntake.
  const leads = parseLeadgen(payload);
  if (leads.length) {
    const outcomes = await leadgen(leads).catch((error) => {
      console.error("[meta-webhook] leadgen", error instanceof Error ? error.message : error);
      return [] as Array<{ outcome: string }>;
    });
    for (const o of outcomes) {
      if (o.outcome === "created" || o.outcome === "merged") result.ingested += 1;
      else if (o.outcome === "duplicate") result.duplicates += 1;
      else if (o.outcome === "failed") result.failed += 1;
      else result.ignored += 1;
    }
  }

  // Comentarios de Instagram -> DM privado. Nunca lanza: los fallos quedan en InstagramCommentReply.
  if (payload.object === "instagram") {
    const c = await comments(payload).catch((error) => {
      console.error("[meta-webhook] comentarios de Instagram", error instanceof Error ? error.message : error);
      return null;
    });
    if (c && c.comments > 0) console.info("[meta-webhook] comentarios", c);
  }

  await Promise.all(Array.from(touched).map((id) => touch(id)));
  return result;
}
