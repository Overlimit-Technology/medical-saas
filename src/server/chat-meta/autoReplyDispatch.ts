import { prisma } from "@/lib/prisma";
import { chileMinutesAt, pickAutoReply, type AutoReplyConfig } from "@/lib/chat/autoReplies";
import { chileDateString } from "@/lib/chileTime";
import { toMinutes } from "@/lib/clinic/hours";
import { HolidayService } from "@/server/holidays/HolidayService";
import { MetaChatService } from "./MetaChatService";

/** Lee la configuración guardada; si no hay o está mal formada, no responde nada. */
export function parseAutoReplyConfig(value: unknown): AutoReplyConfig | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<AutoReplyConfig>;
  const keywords = Array.isArray(v.keywords)
    ? v.keywords.filter((k): k is { keyword: string; reply: string } => typeof k?.keyword === "string" && typeof k?.reply === "string" && k.keyword.trim() !== "" && k.reply.trim() !== "").slice(0, 50)
    : [];
  const a = v.afterHours;
  const afterHours = a && typeof a === "object"
    ? { enabled: a.enabled === true, from: String(a.from ?? ""), to: String(a.to ?? ""), reply: String(a.reply ?? "") }
    : { enabled: false, from: "", to: "", reply: "" };
  return { keywords, afterHours };
}

/** La sede está cerrada ahora: fuera de su horario, un día que no atiende o un feriado (Configuración › Días y horario). */
export async function isClinicClosed(clinicId: string, now = new Date()): Promise<boolean> {
  const day = chileDateString(now);
  const hours = (await HolidayService.calendar(clinicId, day, day)).hoursOn(day);
  const at = chileMinutesAt(now);
  return !hours || at < toMinutes(hours.open) || at >= toMinutes(hours.close);
}

/** Se llama por cada mensaje entrante nuevo. Errores no frenan la ingesta: quedan en el log. Devuelve true si respondió. */
export async function dispatchAutoReply(clinicId: string, conversationId: string, text: string): Promise<boolean> {
  const settings = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { autoReplies: true } });
  const config = parseAutoReplyConfig(settings?.autoReplies);
  if (!config) return false;
  const now = new Date();
  const reply = pickAutoReply(text, now, config, config.afterHours.enabled ? await isClinicClosed(clinicId, now) : undefined);
  if (!reply) return false;
  return (await MetaChatService.sendAutoReply({ clinicId, conversationId, text: reply })) !== null;
}
