/**
 * 2.5 · «Estado del canal»: por que un aviso salio por correo y no por WhatsApp, en palabras simples.
 * Los codigos vienen de policy.ts (SKIP_REASONS) mas WA_FAILED (WhatsApp lo intento y fallo).
 */
export const EMAIL_FALLBACK_REASON: Record<string, string> = {
  WA_NOT_CONNECTED: "sin WhatsApp conectado",
  WA_TEMPLATE: "plantilla pendiente",
  WA_QUOTA: "cupo agotado",
  NO_WA_CONSENT: "paciente sin consentimiento",
  NO_PHONE: "sin celular válido",
  CHANNEL_DECLINED: "pidió no recibir WhatsApp",
  WA_FAILED: "WhatsApp falló y se envió por correo",
};

export const fallbackReasonLabel = (code: string | null | undefined) => (code ? EMAIL_FALLBACK_REASON[code] ?? code : null);

/** Agrupa los avisos que salieron por correo segun el motivo, de mas a menos frecuente. */
export function summarizeFallbacks(rows: Array<{ code: string | null; count: number }>) {
  const byCode = new Map<string, number>();
  for (const r of rows) {
    if (!r.code) continue;
    byCode.set(r.code, (byCode.get(r.code) ?? 0) + r.count);
  }
  return Array.from(byCode.entries())
    .map(([code, count]) => ({ code, label: fallbackReasonLabel(code)!, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Diagnostico actual de la sede: que impide hoy que los avisos salgan por WhatsApp. */
export function currentBlockers(input: { connected: boolean; reminderTemplateStatus: string | null; quotaAllowed: boolean }): string[] {
  const out: string[] = [];
  if (!input.connected) out.push(EMAIL_FALLBACK_REASON.WA_NOT_CONNECTED);
  else if (input.reminderTemplateStatus !== "APPROVED") out.push(EMAIL_FALLBACK_REASON.WA_TEMPLATE);
  if (!input.quotaAllowed) out.push(EMAIL_FALLBACK_REASON.WA_QUOTA);
  return out;
}
