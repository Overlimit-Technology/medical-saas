import { weekdayOf } from "@/lib/chileTime";
import { describeWeek, isDayHours, savedWeek, type DayHours, type WeekHours } from "./hours";

/** Días y horas en que atiende un profesional, cuando no son los de la clínica. Funciones puras. */
export type OwnHours = { week: WeekHours; /** Descanso del medio, el mismo todos los días. */ pause: DayHours | null };

export const VISIT_MINUTES = [15, 20, 30, 45, 60, 90] as const;

export function readOwnHours(raw: unknown): OwnHours | null {
  const value = raw as { week?: unknown; pause?: unknown } | null;
  if (!value || typeof value !== "object") return null;
  const week = savedWeek({ weeklyHours: value.week });
  if (!week) return null;
  return { week, pause: isDayHours(value.pause) ? { open: value.pause.open, close: value.pause.close } : null };
}

/** Los tramos en que atiende ese día: el horario de la clínica, recortado por el suyo y por su descanso. */
export function blocksOn(clinic: DayHours | null, own: OwnHours | null, date: string): DayHours[] {
  if (!clinic) return [];
  if (!own) return [clinic];
  const mine = own.week[weekdayOf(date)];
  if (!mine) return [];
  const open = mine.open > clinic.open ? mine.open : clinic.open;
  const close = mine.close < clinic.close ? mine.close : clinic.close;
  if (open >= close) return [];
  const { pause } = own;
  if (!pause || pause.close <= open || pause.open >= close) return [{ open, close }];
  return [
    { open, close: pause.open },
    { open: pause.close, close },
  ].filter((b) => b.open < b.close);
}

/** «martes y jueves de 09:00 a 18:00, con descanso de 13:00 a 14:00». */
export const describeOwn = (own: OwnHours) => `${describeWeek(own.week)}${own.pause ? `, con descanso de ${own.pause.open} a ${own.pause.close}` : ""}`;
