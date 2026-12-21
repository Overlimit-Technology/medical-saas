/**
 * F-017 · «Cualquier profesional» en la reserva online: cada hora se ofrece una sola vez y, al reservar, la cita
 * queda con quien tenga menos citas ese día (a igualdad, por nombre), entre los que están libres a esa hora.
 */

export const ANY_PROFESSIONAL = "any";

export type SlotLike = { doctorId: string; date: string; time: string; startAt: string; endAt: string };

/** Une las horas de todos los profesionales: una por hora, con cuántos profesionales la tienen libre. */
export function mergeAnySlots<T extends SlotLike>(slots: T[], limit = 300): (SlotLike & { doctorId: typeof ANY_PROFESSIONAL; options: number })[] {
  const byStart = new Map<string, SlotLike & { doctorId: typeof ANY_PROFESSIONAL; options: number }>();
  for (const s of slots) {
    const hit = byStart.get(s.startAt);
    if (hit) hit.options += 1;
    else byStart.set(s.startAt, { doctorId: ANY_PROFESSIONAL, date: s.date, time: s.time, startAt: s.startAt, endAt: s.endAt, options: 1 });
  }
  return Array.from(byStart.values())
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
    .slice(0, limit);
}

/** Elige entre los libres a esa hora: menos citas ese día primero; a igualdad, por nombre (estable y explicable). */
export function pickProfessional(candidates: string[], load: Map<string, number>, names: Map<string, string>): string | null {
  const unique = Array.from(new Set(candidates));
  if (!unique.length) return null;
  return unique.sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0) || (names.get(a) ?? a).localeCompare(names.get(b) ?? b, "es"))[0];
}
