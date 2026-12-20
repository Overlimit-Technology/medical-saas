/**
 * 2.2 · Botones «Confirmar» y «Cancelar» del recordatorio por WhatsApp.
 * El payload del botón es corto y sin datos personales: `zc:c:<patientId>` (confirmar) o `zc:x:<patientId>` (cancelar).
 * Al recibir la respuesta se exige que el teléfono que respondió sea el del paciente.
 */
export type ReminderAction = "confirm" | "cancel";

export function reminderButtonPayload(action: ReminderAction, patientId: string): string {
  return `zc:${action === "confirm" ? "c" : "x"}:${patientId}`;
}

export function parseReminderButton(payload: string | null | undefined): { action: ReminderAction; patientId: string } | null {
  const m = /^zc:([cx]):([A-Za-z0-9_-]{8,64})$/.exec((payload ?? "").trim());
  if (!m) return null;
  return { action: m[1] === "c" ? "confirm" : "cancel", patientId: m[2] };
}

/** Mismo número (se comparan los últimos 9 dígitos: +56 9 1234 5678 = 912345678). */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = (a ?? "").replace(/\D/g, "");
  const db = (b ?? "").replace(/\D/g, "");
  if (da.length < 8 || db.length < 8) return false;
  return da.slice(-9) === db.slice(-9);
}

/** Respuesta al paciente después de apretar el botón. */
export function reminderReplyText(action: ReminderAction, outcome: { done: number; times: string[]; problem: string | null }): string {
  if (outcome.done > 0) {
    const when = outcome.times.length ? ` (${outcome.times.join(", ")})` : "";
    return action === "confirm"
      ? `¡Listo! Confirmamos tu cita${outcome.done > 1 ? "s" : ""}${when}. Te esperamos.`
      : `Listo, cancelamos tu cita${outcome.done > 1 ? "s" : ""}${when}. Si quieres otra hora, responde este mensaje.`;
  }
  return outcome.problem ?? "No encontramos una cita pendiente para responder. Si necesitas ayuda, escríbenos aquí.";
}
