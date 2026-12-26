import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "@/lib/chileTime";
import type { WeekHours } from "@/lib/clinic/hours";
import { blocksOn, type OwnHours } from "@/lib/clinic/ownHours";

/** Fecha de hoy en Chile (YYYY-MM-DD). */
export const todayStr = () => chileDateString(new Date());

const partsFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });

/** Minutos desde la medianoche, en hora de Chile. */
export function chileMinutes(iso: string | Date) {
  const parts = partsFmt.formatToParts(typeof iso === "string" ? new Date(iso) : iso);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export const dateOf = (iso: string) => chileDateString(new Date(iso));

export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const parseHHMM = (v: string, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};

/** Desde y hasta qué hora se atiende ese día (Configuración › Días y horario). Sin fecha, lo que cubre toda la semana. */
export function dayBounds(ctx: { openingTime: string; closingTime: string; week?: WeekHours } | null, dateStr: string | null) {
  const day = dateStr ? ctx?.week?.[weekdayOf(dateStr)] : null;
  return { open: parseHHMM(day?.open ?? ctx?.openingTime ?? "", 8 * 60), close: parseHHMM(day?.close ?? ctx?.closingTime ?? "", 20 * 60) };
}

/** Los tramos del día (en minutos) en que atiende ese profesional. Vacío = ese día no atiende. */
export function worksAt(ctx: { week?: WeekHours } | null, hours: OwnHours | null, dateStr: string): Array<[number, number]> {
  const day = ctx?.week?.[weekdayOf(dateStr)];
  return blocksOn(day ?? null, hours, dateStr).map((b) => [parseHHMM(b.open, 0), parseHHMM(b.close, 24 * 60)]);
}

/** Lo que queda fuera de esos tramos dentro de la jornada que se dibuja. */
export function outsideOf(blocks: Array<[number, number]>, open: number, close: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = open;
  for (const [from, to] of blocks) {
    if (from > at) out.push([at, Math.min(from, close)]);
    at = Math.max(at, to);
  }
  if (at < close) out.push([at, close]);
  return out;
}

/** Instante a partir de fecha local y minutos del día. */
export const toInstant = (dateStr: string, minutes: number) => chileLocalToDate(dateStr, hhmm(minutes));

/** Lunes de la semana de una fecha. */
export function mondayOf(dateStr: string) {
  const wd = (weekdayOf(dateStr) + 6) % 7; // 0 = lunes
  return addDaysToDateString(dateStr, -wd);
}

export const addDays = addDaysToDateString;

/** Rango [desde, hasta) de la vista. */
export function rangeFor(view: "dia" | "semana" | "mes", dateStr: string) {
  if (view === "dia") return { from: dateStr, to: addDaysToDateString(dateStr, 1) };
  if (view === "semana") {
    const mon = mondayOf(dateStr);
    return { from: mon, to: addDaysToDateString(mon, 7) };
  }
  const first = `${dateStr.slice(0, 7)}-01`;
  const gridStart = mondayOf(first);
  return { from: gridStart, to: addDaysToDateString(gridStart, 42) };
}

const longFmt = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const monthFmt = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "short" });

const utcDate = (dateStr: string) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const labelDay = (dateStr: string) => cap(longFmt.format(utcDate(dateStr)).replace(",", ""));
export const labelMonth = (dateStr: string) => cap(monthFmt.format(utcDate(dateStr)));
export const labelWeekday = (dateStr: string) => cap(shortDay.format(utcDate(dateStr)).replace(".", ""));
export const dayNumber = (dateStr: string) => Number(dateStr.slice(8, 10));
export const sameMonth = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);
