import type { ChannelConsent } from "@/lib/crm/contacts";

/**
 * PS12 · Reglas puras de envío (sin base ni red), para poder probarlas una a una.
 *
 * Consentimiento (D-196):
 * - Un «no» explícito en un canal (`channelConsent.whatsapp === false`) bloquea ese canal para todo.
 * - Avisos transaccionales (recordatorio, confirmación, lista de espera, documento): salen salvo ese «no».
 *   La baja de comunicaciones (`communicationsConsent === false`) los permite: son parte de la atención pedida.
 * - Lo demás (encuesta y cualquier cosa no transaccional) exige `communicationsConsent === true`.
 */
export type Channel = "whatsapp" | "email";
export type RequestedChannel = Channel | "auto";

export type RecipientFacts = {
  email: string | null;
  phoneE164: string | null;
  communicationsConsent: boolean | null;
  channelConsent: ChannelConsent;
};

export type WhatsAppFacts = { connected: boolean; templateApproved: boolean; /** 2.4: cupo del mes agotado y sin cobro por mensaje extra. */ quotaReached?: boolean };

export const SKIP_REASONS = {
  NO_EMAIL: "No tiene correo registrado.",
  NO_PHONE: "No tiene un celular válido (formato +56 9 …).",
  CHANNEL_DECLINED: "Pidió no recibir mensajes por este canal.",
  NO_CONSENT: "No ha aceptado recibir comunicaciones.",
  WA_NOT_CONNECTED: "WhatsApp no está conectado en la sede.",
  WA_TEMPLATE: "La plantilla de WhatsApp aún no está aprobada por Meta.",
  WA_QUOTA: "Se llegó al cupo de WhatsApp del mes y el cobro por mensaje extra está desactivado.",
} as const;
export type SkipCode = keyof typeof SKIP_REASONS;

/** ¿Se le puede escribir por este canal? null = sí; si no, el motivo. */
export function channelBlock(channel: Channel, r: RecipientFacts, transactional: boolean, wa: WhatsAppFacts): SkipCode | null {
  if (r.channelConsent[channel] === false) return "CHANNEL_DECLINED";
  if (!transactional && r.communicationsConsent !== true) return "NO_CONSENT";
  if (channel === "email") return r.email ? null : "NO_EMAIL";
  if (!r.phoneE164) return "NO_PHONE";
  if (!wa.connected) return "WA_NOT_CONNECTED";
  if (!wa.templateApproved) return "WA_TEMPLATE";
  if (wa.quotaReached) return "WA_QUOTA";
  return null;
}

/** Orden de canales a probar: «auto» intenta WhatsApp y si no, correo. */
export const channelOrder = (requested: RequestedChannel): Channel[] => (requested === "auto" ? ["whatsapp", "email"] : [requested]);

/** Canales posibles en orden, y por qué se descartó cada uno de los otros. */
export function planChannels(requested: RequestedChannel, r: RecipientFacts, transactional: boolean, wa: WhatsAppFacts) {
  const usable: Channel[] = [];
  const blocked: Array<{ channel: Channel; code: SkipCode }> = [];
  for (const ch of channelOrder(requested)) {
    const code = channelBlock(ch, r, transactional, wa);
    if (code) blocked.push({ channel: ch, code });
    else usable.push(ch);
  }
  return { usable, blocked };
}

/** Texto del motivo cuando no sale por ningún canal. */
export const describeBlocked = (blocked: Array<{ channel: Channel; code: SkipCode }>) =>
  blocked.map((b) => `${b.channel === "whatsapp" ? "WhatsApp" : "Correo"}: ${SKIP_REASONS[b.code]}`).join(" ");
