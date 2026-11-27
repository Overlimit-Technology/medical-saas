import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "@/lib/chileTime";

/**
 * Fechas de un evento de la clínica. Como en Discord, un evento tiene una primera fecha y una
 * frecuencia ("Cada viernes", "El cuarto viernes de cada mes"...). Las fechas siguientes se
 * calculan a la misma hora de Chile, así el cambio de horario no corre el evento una hora.
 * Sirve en el servidor y en el navegador (no usa la base de datos).
 */

export type EventFrequency = "NONE" | "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "YEARLY" | "WEEKDAYS";

export const EVENT_FREQUENCIES: EventFrequency[] = ["NONE", "WEEKLY", "BIWEEKLY", "MONTHLY", "YEARLY", "WEEKDAYS"];

export type EventRule = { startAt: Date; endAt: Date; frequency: EventFrequency };
export type Occurrence = { startAt: Date; endAt: Date; date: string };

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const ORDINALS = ["primer", "segundo", "tercer", "cuarto", "último"];
// Tope de vueltas al buscar fechas: un evento diario en 3 años no llega a esto.
const MAX_STEPS = 1500;

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Santiago",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Hora local de Chile "HH:MM" de un instante. */
export function chileClock(date: Date): string {
  return timeFormatter.format(date);
}

function pad(n: number) {
  return `${n}`.padStart(2, "0");
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Qué número de ese día de la semana es en el mes (1 a 4; 5 = el último). */
function nthInMonth(day: number) {
  return Math.min(5, Math.ceil(day / 7));
}

function nthWeekdayOfMonth(year: number, month: number, weekday: number, nth: number) {
  const first = weekdayOf(`${year}-${pad(month)}-01`);
  let day = 1 + ((weekday - first + 7) % 7) + 7 * (Math.min(nth, 5) - 1);
  if (day > daysInMonth(year, month)) day -= 7;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Texto de la frecuencia para una fecha, igual que el selector de Discord ("Un viernes de cada dos"). */
export function frequencyLabel(frequency: EventFrequency, dateStr: string): string {
  const weekday = WEEKDAYS[weekdayOf(dateStr)];
  const [, month, day] = dateStr.split("-").map(Number);
  switch (frequency) {
    case "WEEKLY":
      return `Cada ${weekday}`;
    case "BIWEEKLY":
      return `Un ${weekday} de cada dos`;
    case "MONTHLY":
      return `El ${ORDINALS[nthInMonth(day) - 1]} ${weekday} de cada mes`;
    case "YEARLY":
      return `El ${day} ${MONTHS_SHORT[month - 1]} de cada año`;
    case "WEEKDAYS":
      return "Todos los días hábiles (de lunes a viernes)";
    default:
      return "No se repite";
  }
}

/** La fecha candidata número `i` (AAAA-MM-DD), o null si ese paso no cae en una fecha del evento. */
function candidateDate(firstDate: string, frequency: EventFrequency, i: number): string | null {
  const [year, month, day] = firstDate.split("-").map(Number);
  switch (frequency) {
    case "WEEKLY":
      return addDaysToDateString(firstDate, 7 * i);
    case "BIWEEKLY":
      return addDaysToDateString(firstDate, 14 * i);
    case "WEEKDAYS": {
      const date = addDaysToDateString(firstDate, i);
      const weekday = weekdayOf(date);
      return weekday >= 1 && weekday <= 5 ? date : null;
    }
    case "MONTHLY": {
      const monthIndex = month - 1 + i;
      const y = year + Math.floor(monthIndex / 12);
      const m = (monthIndex % 12) + 1;
      return nthWeekdayOfMonth(y, m, weekdayOf(firstDate), nthInMonth(day));
    }
    case "YEARLY": {
      const y = year + i;
      return `${y}-${pad(month)}-${pad(Math.min(day, daysInMonth(y, month)))}`;
    }
    default:
      return i === 0 ? firstDate : null;
  }
}

/** Fechas del evento que se cruzan con [from, to), en orden. */
export function occurrencesBetween(rule: EventRule, from: Date, to: Date, limit = 400): Occurrence[] {
  const duration = Math.max(0, rule.endAt.getTime() - rule.startAt.getTime());
  const firstDate = chileDateString(rule.startAt);
  const clock = chileClock(rule.startAt);
  const steps = rule.frequency === "NONE" ? 1 : MAX_STEPS;
  const out: Occurrence[] = [];
  for (let i = 0; i < steps; i++) {
    const date = candidateDate(firstDate, rule.frequency, i);
    if (!date) continue;
    const startAt = chileLocalToDate(date, clock);
    if (startAt >= to) break;
    const endAt = new Date(startAt.getTime() + duration);
    if (endAt > from) out.push({ startAt, endAt, date });
    if (out.length >= limit) break;
  }
  return out;
}

/** Las próximas fechas que todavía no terminan. */
export function nextOccurrences(rule: EventRule, now: Date, count: number): Occurrence[] {
  // Sin tope de fin: se busca hasta 3 años adelante, suficiente para cualquier frecuencia.
  const horizon = new Date(now.getTime() + 3 * 366 * 86_400_000);
  return occurrencesBetween(rule, now, horizon, count);
}

/** ¿Es este instante el inicio de una de las fechas del evento? */
export function isOccurrenceStart(rule: EventRule, at: Date): boolean {
  const window = occurrencesBetween(rule, new Date(at.getTime() - 60_000), new Date(at.getTime() + 60_000), 3);
  return window.some((o) => o.startAt.getTime() === at.getTime());
}

/** Un evento que se repite nunca "termina"; uno de una vez termina con su fecha. */
export function isOver(rule: EventRule, now: Date) {
  return rule.frequency === "NONE" ? rule.endAt <= now : false;
}
