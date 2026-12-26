/** Notas que escribe la app al crear una cita: dicen de dónde salió, no a qué viene la persona. */
export const BOOKED_ONLINE = "Reservó por internet.";
export const FROM_WAITLIST = "Desde la lista de espera.";
export const FROM_INBOX = "Agendada desde la bandeja de mensajes";
export const fromBudget = (number: number | string) => `Desde el presupuesto N.º ${number}`;

// Las reservas hechas antes del 26-12-2026 traen este texto, con o sin tildes.
const OLD_ONLINE = /Reserva online[.,] pendiente de confirmaci[oó]n por recepci[oó]n\.?/i;
const BY_THE_APP = [/Reservó por internet\.?/, /Desde la lista de espera\.?/, /Agendada desde la bandeja de mensajes\.?/, /Desde el presupuesto N\.º \S+/];

/** Nota de la cita para mostrar. Las reservas antiguas decían «pendiente» aunque recepción ya las hubiera confirmado. */
export function visitNote(notes?: string | null): string | null {
  const text = (notes ?? "").replace(OLD_ONLINE, BOOKED_ONLINE).trim();
  return text && text !== "[demo]" ? text : null;
}

/** Solo lo que se escribió sobre la visita. Es lo único que puede llegar al motivo de la consulta y al documento firmado. */
export function visitReason(notes?: string | null): string | null {
  const text = BY_THE_APP.reduce((t, rx) => t.replace(rx, ""), visitNote(notes) ?? "").trim();
  return text || null;
}
