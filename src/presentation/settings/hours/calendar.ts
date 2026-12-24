import { addDaysToDateString, weekdayOf } from "@/lib/chileTime";
import { DAY_NAMES, mainHours, type DayHours, type WeekHours } from "@/lib/clinic/hours";

export type YearData = {
  holidays: Array<{ date: string; name: string; regional: boolean; worked: boolean }>;
  opened: string[];
  closures: Array<{ id: string; date: string; name: string | null }>;
};
export type DayKind = "open" | "opened" | "weekday" | "holiday" | "closure";
export type DayInfo = { date: string; kind: DayKind; hours: DayHours | null; name: string | null };

/** Qué pasa un día en la sede: mismo orden de reglas que `HolidayService` en el servidor. */
export function dayInfo(date: string, week: WeekHours, closedOnHolidays: boolean, years: Record<number, YearData>): DayInfo {
  const data = years[Number(date.slice(0, 4))];
  const w = weekdayOf(date);
  const holiday = data?.holidays.filter((h) => h.date === date).map((h) => h.name).join(" · ") || null;
  const closure = data?.closures.find((c) => c.date === date);
  if (closure) return { date, kind: "closure", hours: null, name: closure.name };
  if (data?.opened.includes(date)) return { date, kind: "opened", hours: week[w] ?? mainHours(week), name: holiday };
  if (holiday && closedOnHolidays) return { date, kind: "holiday", hours: null, name: holiday };
  if (!week[w]) return { date, kind: "weekday", hours: null, name: `${pluralDay(w)} no atiendes` };
  return { date, kind: "open", hours: week[w], name: holiday };
}

export const pluralDay = (w: number) => `Los ${DAY_NAMES[w]}${w === 0 || w === 6 ? "s" : ""}`;

/** Días seguidos cerrados a mano por lo mismo: «Vacaciones, del 1 al 15 de febrero» es un solo cierre. */
export function closureBlock(date: string, years: Record<number, YearData>): { from: string; to: string } {
  const at = (d: string) => years[Number(d.slice(0, 4))]?.closures.find((c) => c.date === d);
  const name = at(date)?.name ?? null;
  const joined = (d: string) => at(d) !== undefined && (at(d)!.name ?? null) === name;
  let from = date;
  let to = date;
  while (joined(addDaysToDateString(from, -1))) from = addDaysToDateString(from, -1);
  while (joined(addDaysToDateString(to, 1))) to = addDaysToDateString(to, 1);
  return { from, to };
}

const fmt = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-CL", { ...opts, timeZone: "UTC" });
export const longDay = (date: string) => fmt(date, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
export const shortDay = (date: string) => fmt(date, { day: "numeric", month: "short" }).replace(".", "").replace("-", " ");
export const monthName = (ym: string) => fmt(`${ym}-15`, { month: "long", year: "numeric" });

/** «Del 1 al 15 de febrero», «del 28 de enero al 3 de febrero». */
export function rangeText(from: string, to: string) {
  if (from === to) return longDay(from);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${sameMonth ? Number(from.slice(8)) : fmt(from, { day: "numeric", month: "long" })} al ${fmt(to, { day: "numeric", month: "long" })}`;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

/** Lo que viene cerrado (feriados y cierres, no los días de la semana que nunca se atienden), agrupado. */
export function upcoming(today: string, days: number, week: WeekHours, closedOnHolidays: boolean, years: Record<number, YearData>) {
  const out: Array<{ from: string; to: string; name: string; kind: DayKind }> = [];
  for (let i = 0; i < days; i++) {
    const date = addDaysToDateString(today, i);
    if (!years[Number(date.slice(0, 4))]) continue;
    const info = dayInfo(date, week, closedOnHolidays, years);
    if (info.kind === "closure") {
      const prev = out[out.length - 1];
      const block = closureBlock(date, years);
      if (prev?.kind === "closure" && date <= prev.to) continue;
      out.push({ from: date, to: block.to, name: info.name || "Cerrado", kind: "closure" });
      // Un feriado que cae en un día que igual no se atiende no cambia nada: no se lista.
    } else if (info.kind === "holiday" && week[weekdayOf(date)]) out.push({ from: date, to: date, name: info.name ?? "Feriado", kind: "holiday" });
  }
  return out;
}
