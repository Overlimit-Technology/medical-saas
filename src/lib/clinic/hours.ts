import { addDaysToDateString, weekdayOf } from "@/lib/chileTime";

/**
 * Horario de atención de la sede, día por día. Funciones puras: las usan la reserva por internet, la agenda,
 * los correos y Configuración › Días y horario.
 */
export type DayHours = { open: string; close: string };
/** Posición = día de la semana (0 domingo … 6 sábado). null = ese día no se atiende. */
export type WeekHours = Array<DayHours | null>;
export type ClinicHoursRow = { weeklyHours?: unknown; openingTime?: string | null; closingTime?: string | null };

export const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"] as const;
/** La semana parte el lunes, como en cualquier calendario chileno. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const toMinutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));

export function isDayHours(v: unknown): v is DayHours {
  const d = v as DayHours | null;
  return Boolean(d) && typeof d === "object" && HHMM.test(d!.open ?? "") && HHMM.test(d!.close ?? "") && d!.open < d!.close;
}

/** La semana guardada, o null si la sede nunca la definió. */
export function savedWeek(row: ClinicHoursRow | null | undefined): WeekHours | null {
  const raw = row?.weeklyHours;
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const week = raw.map((d) => (isDayHours(d) ? { open: d.open, close: d.close } : null));
  return week.some(Boolean) ? week : null;
}

/** La semana de la sede. Si nunca se definió: lunes a sábado con la hora de abrir y cerrar de siempre. */
export function weekOf(row: ClinicHoursRow | null | undefined): WeekHours {
  const saved = savedWeek(row);
  if (saved) return saved;
  const open = HHMM.test(row?.openingTime ?? "") ? row!.openingTime! : "08:00";
  const close = HHMM.test(row?.closingTime ?? "") ? row!.closingTime! : "20:00";
  const day = open < close ? { open, close } : { open: "08:00", close: "20:00" };
  return [null, day, day, day, day, day, day].map((d) => (d ? { ...d } : null));
}

const same = (a: DayHours | null, b: DayHours | null) => a?.open === b?.open && a?.close === b?.close;

/** El horario que más se repite: es «el horario» de la sede; los demás días son la excepción. */
export function mainHours(week: WeekHours): DayHours {
  const days = WEEK_ORDER.map((d) => week[d]).filter((d): d is DayHours => Boolean(d));
  let best: DayHours | null = null;
  let count = 0;
  for (const d of days) {
    const n = days.filter((x) => same(x, d)).length;
    if (n > count) [best, count] = [d, n];
  }
  return best ? { ...best } : { open: "08:00", close: "20:00" };
}

/** Desde la apertura más temprana hasta el cierre más tarde: lo que se dibuja en la agenda de la semana. */
export function widestHours(week: WeekHours): DayHours {
  const days = week.filter((d): d is DayHours => Boolean(d));
  if (!days.length) return { open: "08:00", close: "20:00" };
  return { open: days.map((d) => d.open).sort()[0], close: days.map((d) => d.close).sort().reverse()[0] };
}

const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`);

/** «lunes a viernes», «lunes, miércoles y viernes», «todos los días». */
export function dayRange(days: number[]): string {
  const at = days.map((d) => WEEK_ORDER.indexOf(d as (typeof WEEK_ORDER)[number])).sort((a, b) => a - b);
  if (at.length === 7) return "todos los días";
  const parts: string[] = [];
  for (let i = 0; i < at.length; ) {
    let j = i;
    while (j + 1 < at.length && at[j + 1] === at[j] + 1) j++;
    const name = (k: number) => DAY_NAMES[WEEK_ORDER[at[k]]];
    if (j - i >= 2) parts.push(`${name(i)} a ${name(j)}`);
    else for (let k = i; k <= j; k++) parts.push(name(k));
    i = j + 1;
  }
  return list(parts);
}

/** «lunes a viernes de 08:00 a 20:00 y sábado de 09:00 a 13:00». Vacío si no hay ningún día. */
export function describeWeek(week: WeekHours): string {
  const groups: Array<{ hours: DayHours; days: number[] }> = [];
  for (const d of WEEK_ORDER) {
    const hours = week[d];
    if (!hours) continue;
    const g = groups.find((x) => same(x.hours, hours));
    if (g) g.days.push(d);
    else groups.push({ hours, days: [d] });
  }
  const parts = groups.map((g) => `${dayRange(g.days)} de ${g.hours.open} a ${g.hours.close}`);
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join("; ")} y ${parts[parts.length - 1]}`;
}

/** Minutos que la sede atiende entre dos fechas (inclusive), sin contar feriados. Para la ocupación. */
export function openMinutesBetween(week: WeekHours, from: string, to: string, onlyWeekday?: number): number {
  let total = 0;
  for (let d = from; d <= to; d = addDaysToDateString(d, 1)) {
    const w = weekdayOf(d);
    const hours = week[w];
    if (hours && (onlyWeekday === undefined || onlyWeekday === w)) total += toMinutes(hours.close) - toMinutes(hours.open);
  }
  return total;
}
