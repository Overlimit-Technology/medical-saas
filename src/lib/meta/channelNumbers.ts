import { PAID_CHANNEL_CLP, normalizePlanKey, type PlanKey } from "@/lib/plans/catalog";

/**
 * 2.3 · Numeros y canales por sede.
 * - Una sede puede tener varios numeros de WhatsApp, cada uno con nombre; uno es el «por defecto».
 * - Los avisos automaticos salen del numero por defecto; las respuestas de la bandeja, del numero que recibio el mensaje.
 * - Instagram y Messenger cuestan $5.000 + IVA al mes cada uno en Esencial y Consulta; en Plus y Total van incluidos.
 */
export type NumberRow = { id: string; status: string; isDefault?: boolean | null; createdAt: Date | string };

/** El numero por defecto conectado; si ninguno esta marcado (o el marcado se desconecto), el conectado mas antiguo. */
export function pickDefaultNumber<T extends NumberRow>(rows: T[]): T | null {
  const connected = rows.filter((r) => r.status === "CONNECTED").sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return connected.find((r) => r.isDefault) ?? connected[0] ?? null;
}

/** Nombre del numero para el equipo: recortado, sin saltos, hasta 40 caracteres; vacio = sin nombre. */
export function cleanNumberLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 40);
  return v || null;
}

export type PricedChannel = "WHATSAPP" | "INSTAGRAM" | "MESSENGER";

/** Cargo mensual (CLP, sin IVA) por conectar el canal en ese plan. WhatsApp siempre va incluido. */
export function channelMonthlyFee(planKey: PlanKey | string | null | undefined, channel: PricedChannel): number {
  if (channel === "WHATSAPP") return 0;
  const key = normalizePlanKey(planKey) ?? "total";
  return key === "esencial" || key === "consulta" ? PAID_CHANNEL_CLP : 0;
}

/** Suma de los canales con costo conectados (para la cuota; cada canal se cobra una vez aunque tenga varias paginas). */
export function paidChannelsTotal(rows: Array<{ channel: string; status: string; monthlyFeeClp: number }>): number {
  const byChannel = new Map<string, number>();
  for (const r of rows) {
    if (r.status !== "CONNECTED" || r.monthlyFeeClp <= 0) continue;
    byChannel.set(r.channel, Math.max(byChannel.get(r.channel) ?? 0, r.monthlyFeeClp));
  }
  return Array.from(byChannel.values()).reduce((a, b) => a + b, 0);
}
