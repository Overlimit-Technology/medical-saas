import { addDaysToDateString, chileDateString, weekdayOf } from "@/lib/chileTime";
import { toMinutes } from "@/lib/clinic/hours";
import { weekdaysFor, type FreeSlot } from "@/lib/clinical/closure";
import { prisma } from "@/lib/prisma";
import { BookingService, type BookingSlot } from "@/server/booking/BookingService";

/**
 * Horas libres de verdad para el próximo control: miran la agenda del profesional, los boxes, las horas del paciente,
 * los feriados y las vacaciones. Así, al firmar, la hora elegida no choca.
 */
export type SlotSearch = { clinicId: string; doctorId: string; patientId: string; /** El box de hoy: se prefiere. */ boxId: string; minutes: number; /** Desde qué día. */ from: string; /** Hora parecida (HH:MM). */ near: string };
export type FreeDay = { date: string; slots: Array<FreeSlot & { time: string }> };

const HORIZON_DAYS = 400;
/** Cuántos días seguidos se revisan buscando hora. */
const SEARCH_DAYS = 28;
const PER_WEEK: Record<number, number> = { 1: 5, 2: 3, 3: 2 };

const pick = (s: BookingSlot): FreeSlot & { time: string } => ({ startAt: s.startAt, boxId: s.boxId!, time: s.time });

/** La hora más parecida; si dos quedan igual de cerca, la más temprana. */
const nearest = (slots: BookingSlot[], time: string) =>
  slots.reduce((best, s) => (Math.abs(toMinutes(s.time) - toMinutes(time)) < Math.abs(toMinutes(best.time) - toMinutes(time)) ? s : best));

async function search(q: SlotSearch, days: number): Promise<Map<string, BookingSlot[]>> {
  const clinic = await BookingService.clinicById(q.clinicId);
  const slots = await BookingService.computeSlots(prisma, clinic, {
    doctorId: q.doctorId,
    fromDate: q.from,
    days,
    durationMinutes: q.minutes,
    inside: { horizonDays: HORIZON_DAYS, patientId: q.patientId, boxId: q.boxId },
  });
  const out = new Map<string, BookingSlot[]>();
  for (const s of slots) out.set(s.date, [...(out.get(s.date) ?? []), s]);
  return out;
}

/** Los primeros días con hora desde la fecha pedida, y la hora que más se parece a la de hoy. */
export async function freeDays(q: SlotSearch, limit = 5): Promise<{ days: FreeDay[]; suggested: FreeSlot | null }> {
  const found = Array.from((await search(q, SEARCH_DAYS)).entries()).slice(0, limit);
  const days = found.map(([date, slots]) => ({ date, slots: slots.map(pick) }));
  if (!found.length) return { days, suggested: null };
  const { startAt, boxId } = pick(nearest(found[0][1], q.near));
  return { days, suggested: { startAt, boxId } };
}

/**
 * Propone las horas de un plan de sesiones. Si un día no hay hora (feriado, vacaciones, agenda llena) usa el siguiente
 * con hora libre, y las demás siguen en su día.
 */
export async function planSessions(q: SlotSearch & { total: number; every: number }): Promise<Array<FreeSlot & { time: string; date: string }>> {
  const times = PER_WEEK[q.every];
  const span = Math.min(HORIZON_DAYS, Math.ceil(times ? (q.total / times) * 7 : q.total * q.every) + SEARCH_DAYS);
  const free = await search(q, span);
  // «Todos los días» es de lunes a viernes.
  const dates = Array.from(free.keys()).filter((d) => q.every !== 1 || ![0, 6].includes(weekdayOf(d)));
  if (!dates.length) return [];

  const first = dates[0];
  const pattern = times ? weekdaysFor(times, weekdayOf(first), Array.from(new Set(dates.map(weekdayOf))).sort((a, b) => a - b)) : null;
  const after = (day: string) => {
    if (!pattern) return addDaysToDateString(day, q.every);
    let next = addDaysToDateString(day, 1);
    while (!pattern.includes(weekdayOf(next))) next = addDaysToDateString(next, 1);
    return next;
  };

  const out: Array<FreeSlot & { time: string; date: string }> = [];
  let ideal = first;
  let last = "";
  for (let i = 0; i < q.total; i += 1) {
    const date = dates.find((d) => d >= ideal && d > last);
    if (!date) break;
    out.push({ ...pick(nearest(free.get(date)!, q.near)), date });
    last = date;
    ideal = after(ideal);
  }
  return out;
}

export const isDay = (value: string | null): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
export const todayOrLater = (day: string) => {
  const today = chileDateString(new Date());
  return day > today ? day : today;
};
