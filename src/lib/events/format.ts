import { chileDateString, addDaysToDateString } from "@/lib/chileTime";
import { chileClock, frequencyLabel, type EventFrequency } from "./recurrence";

/** Textos de fechas y el mensaje para compartir de los eventos. Sirve en el servidor y en el navegador. */

const TZ = "America/Santiago";

const shortDay = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const longDayYear = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

const clean = (s: string) => s.replace(/\./g, "").replace(/,/g, "");

/** "hoy", "mañana" o "vie 28 nov", en hora de Chile. */
export function dayLabel(date: Date, now = new Date()): string {
  const day = chileDateString(date);
  const today = chileDateString(now);
  if (day === today) return "hoy";
  if (day === addDaysToDateString(today, 1)) return "mañana";
  return clean(shortDay.format(date));
}

/** Como la tarjeta de Discord: "mañana a las 19:00", "vie 28 nov a las 19:00". */
export function whenLabel(date: Date, now = new Date()): string {
  return `${dayLabel(date, now)} a las ${chileClock(date)}`;
}

/** "viernes 28 de noviembre" (con el año si no es el actual). */
export function longDateLabel(date: Date, now = new Date()): string {
  const sameYear = chileDateString(date).slice(0, 4) === chileDateString(now).slice(0, 4);
  return (sameYear ? longDay : longDayYear).format(date).replace(",", "");
}

export function timeRangeLabel(start: Date, end: Date): string {
  const sameDay = chileDateString(start) === chileDateString(end);
  return sameDay ? `${chileClock(start)} a ${chileClock(end)}` : `${chileClock(start)} al ${clean(shortDay.format(end))} ${chileClock(end)}`;
}

export const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export type ShareMessageInput = {
  title: string;
  description: string;
  startAt: Date;
  endAt: Date;
  frequency: EventFrequency;
  locationLabel: string;
  url: string;
  capacity: number | null;
  now?: Date;
};

/** Mensaje listo para copiar y pegar en WhatsApp, Instagram o un correo. */
export function buildShareMessage(input: ShareMessageInput): string {
  const now = input.now ?? new Date();
  const lines: string[] = [];
  lines.push(`✨ ${input.title.trim()}`);
  lines.push("");
  lines.push(`📅 ${capitalize(longDateLabel(input.startAt, now))}, de ${timeRangeLabel(input.startAt, input.endAt)}`);
  if (input.frequency !== "NONE") lines.push(`🔁 ${frequencyLabel(input.frequency, chileDateString(input.startAt))}`);
  if (input.locationLabel) lines.push(`📍 ${input.locationLabel}`);
  const about = input.description.trim().replace(/\s*\n+\s*/g, " ");
  if (about) {
    lines.push("");
    lines.push(about.length > 280 ? `${about.slice(0, 277).trimEnd()}…` : about);
  }
  lines.push("");
  lines.push(`👉 Inscríbete aquí: ${input.url}`);
  if (input.capacity) lines.push("Cupos limitados.");
  return lines.join("\n");
}

/** Mensaje de una promoción, listo para copiar y pegar. */
export function buildPromotionMessage(input: {
  title: string;
  description: string;
  highlight: string | null;
  validUntil: Date | null;
  url: string;
  clinicName: string;
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const lines: string[] = [];
  lines.push(`🎉 ${input.title.trim()}${input.clinicName ? ` en ${input.clinicName}` : ""}`);
  if (input.highlight?.trim()) lines.push(`💥 ${input.highlight.trim()}`);
  const about = input.description.trim().replace(/\s*\n+\s*/g, " ");
  if (about) {
    lines.push("");
    lines.push(about.length > 280 ? `${about.slice(0, 277).trimEnd()}…` : about);
  }
  lines.push("");
  if (input.validUntil) lines.push(`⏳ Válida hasta el ${longDateLabel(input.validUntil, now)}.`);
  lines.push(`👉 Más información y reserva: ${input.url}`);
  return lines.join("\n");
}
