import { prisma } from "@/lib/prisma";
import { weekdayOf } from "@/lib/chileTime";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { BookingService, type PublicClinic } from "@/server/booking/BookingService";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";
import { runBookingAssistant, type AssistantMessage, type AssistantResult } from "@/server/ai/features/bookingAssistant";

/**
 * F-069 · El asistente de reservas con IA también contesta en el chat del sitio web.
 * - Solo si la sede lo encendió (`WebChatSettings.aiAssistant`), y nunca si alguien del equipo escribió hace poco:
 *   la conversación es de recepción en cuanto responde una persona.
 * - Responde con datos públicos de la sede y horas reales; no reserva: deja el enlace de la reserva en línea.
 * - El mensaje queda en la bandeja como «Asistente virtual», así recepción ve exactamente qué se dijo.
 */

export const ASSISTANT_LABEL = "Asistente virtual";
/** Si alguien del equipo escribió en este plazo, el asistente se queda callado. */
export const HUMAN_QUIET_MS = 30 * 60_000;
/** Tope de respuestas del asistente por sede y día (costos y abuso). */
export const DAILY_LIMIT = 200;

const SHORT_DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** Arma el texto que ve el visitante: la respuesta, hasta 4 horas y el enlace para reservar. Sin base de datos. */
export function composeAssistantReply(result: Pick<AssistantResult, "reply" | "slots" | "intent">, bookingUrl: string | null): string {
  const lines = [result.reply.trim()];
  const slots = result.slots.slice(0, 4);
  if (slots.length) {
    lines.push("", "Horas disponibles:");
    for (const slot of slots) {
      const [, m, d] = slot.date.split("-");
      lines.push(`• ${SHORT_DAYS[weekdayOf(slot.date)]} ${d}-${m} a las ${slot.time} con ${slot.doctorName}`);
    }
  }
  if (result.intent === "BOOK" && bookingUrl) lines.push("", `Reserva aquí: ${bookingUrl}`);
  return lines.join("\n").trim();
}

type AssistantConfig = { clinic: PublicClinic; bookingUrl: string | null };

export type AssistantDeps = {
  /** null: la sede no tiene el asistente encendido. */
  loadConfig(clinicId: string): Promise<AssistantConfig | null>;
  run(input: { clinic: PublicClinic; messages: AssistantMessage[]; allowSlots: boolean }): Promise<AssistantResult>;
  now(): number;
};

async function loadConfig(clinicId: string): Promise<AssistantConfig | null> {
  const row = await prisma.webChatSettings.findUnique({
    where: { clinicId },
    select: {
      aiAssistant: true,
      enabled: true,
      clinic: { select: { id: true, name: true, address: true, phone: true, openingTime: true, closingTime: true, isActive: true, settings: { select: { bookingEnabled: true, bookingKey: true } } } },
    },
  });
  if (!row?.aiAssistant || !row.enabled || !row.clinic.isActive) return null;
  const booking = row.clinic.settings;
  if (booking?.bookingEnabled && booking.bookingKey) {
    const clinic = await BookingService.resolveClinic(booking.bookingKey).catch(() => null);
    const origin = configuredAppOrigin();
    if (clinic) return { clinic, bookingUrl: origin ? `${origin}/reservar/${booking.bookingKey}` : null };
  }
  const c = row.clinic;
  return {
    clinic: { clinicId: c.id, name: c.name, address: c.address, phone: c.phone, openingTime: c.openingTime ?? "09:00", closingTime: c.closingTime ?? "18:00", slotMinutes: 30 },
    bookingUrl: null,
  };
}

const defaultDeps: AssistantDeps = { loadConfig, run: runBookingAssistant, now: () => Date.now() };
let deps: AssistantDeps = defaultDeps;
export function setWebChatAssistantDepsForTests(next: Partial<AssistantDeps> | null) {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps;
}

const daily = new Map<string, { day: string; count: number }>();
function consumeDaily(clinicId: string, now: number) {
  const day = new Date(now).toISOString().slice(0, 10);
  const current = daily.get(clinicId);
  if (!current || current.day !== day) {
    daily.set(clinicId, { day, count: 1 });
    return true;
  }
  if (current.count >= DAILY_LIMIT) return false;
  current.count += 1;
  return true;
}
export function resetWebChatAssistantLimitForTests() {
  daily.clear();
}

/**
 * Se llama después de guardar el mensaje del visitante (y si no saltó una respuesta automática).
 * Devuelve true si el asistente respondió. Los errores no llegan al visitante: quedan en el log.
 */
export async function maybeAssistantReply(input: { clinicId: string; conversationId: string }): Promise<boolean> {
  const config = await deps.loadConfig(input.clinicId);
  if (!config) return false;

  const rows = await MetaChatService.recentTurnsForSystem(input.clinicId, input.conversationId, 12);

  const now = deps.now();
  const humanRecently = rows.some((row) => row.direction === "OUTBOUND" && row.senderType === "USER" && now - new Date(row.createdAt).getTime() < HUMAN_QUIET_MS);
  if (humanRecently) return false;
  if (!consumeDaily(input.clinicId, now)) return false;

  const messages: AssistantMessage[] = rows
    .filter((row) => row.text?.trim())
    .map((row) => ({ role: row.direction === "INBOUND" ? ("user" as const) : ("assistant" as const), text: row.text ?? "" }));
  if (!messages.some((m) => m.role === "user")) return false;

  const result = await deps.run({ clinic: config.clinic, messages, allowSlots: config.bookingUrl !== null });
  const text = composeAssistantReply(result, config.bookingUrl);
  if (!text) return false;
  const sent = await MetaChatService.sendAutoReply({ clinicId: input.clinicId, conversationId: input.conversationId, text, senderLabel: ASSISTANT_LABEL });
  return sent !== null;
}
