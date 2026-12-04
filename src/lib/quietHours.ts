import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";

/**
 * Horas de silencio de la sede ("HH:MM" a "HH:MM", hora de Chile; puede cruzar medianoche).
 * Devuelve cuándo terminan si `now` cae dentro, o null si se puede enviar ya.
 */
export function quietUntil(start: string | null | undefined, end: string | null | undefined, now = new Date()): Date | null {
  if (!start || !end || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || start === end) return null;
  const hhmm = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now);
  const today = chileDateString(now);
  const overnight = start > end;
  const quiet = overnight ? hhmm >= start || hhmm < end : hhmm >= start && hhmm < end;
  if (!quiet) return null;
  const endDay = overnight && hhmm >= start ? addDaysToDateString(today, 1) : today;
  return chileLocalToDate(endDay, end);
}
