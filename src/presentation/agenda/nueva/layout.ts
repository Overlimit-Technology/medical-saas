import type { AgendaAppointment } from "./types";
import { chileMinutes } from "./time";

export type Placed = { a: AgendaAppointment; start: number; end: number; col: number; cols: number };

/** Ubica citas que se cruzan en columnas lado a lado (dentro de un mismo carril o día). */
export function placeOverlaps(items: AgendaAppointment[]): Placed[] {
  const sorted = items
    .map((a) => ({ a, start: chileMinutes(a.startAt), end: Math.max(chileMinutes(a.endAt), chileMinutes(a.startAt) + 10) }))
    .sort((x, y) => x.start - y.start || x.end - y.end);
  const out: Placed[] = [];
  let group: (Placed & { colEnd?: number })[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    group.forEach((g) => out.push({ ...g, cols }));
    group = [];
  };
  for (const it of sorted) {
    if (it.start >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.end > it.start).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col += 1;
    group.push({ ...it, col, cols: 1 });
    groupEnd = Math.max(groupEnd, it.end);
  }
  if (group.length) flush();
  return out;
}

/**
 * Huecos libres de al menos `min` minutos entre las citas de un carril, dentro del horario.
 * `blocked` suma otros tramos ocupados (por ejemplo, un evento de la clínica en esa sala).
 */
export function freeGaps(
  items: AgendaAppointment[],
  open: number,
  close: number,
  notBefore: number,
  min = 30,
  blocked: ReadonlyArray<readonly [number, number]> = []
) {
  const busy: Array<readonly [number, number]> = items
    .filter((a) => a.status !== "CANCELLED" && a.status !== "NO_SHOW")
    .map((a) => [chileMinutes(a.startAt), chileMinutes(a.endAt)] as const);
  busy.push(...blocked);
  busy.sort((x, y) => x[0] - y[0]);
  const gaps: { start: number; end: number }[] = [];
  let cursor = Math.max(open, Math.ceil(notBefore / 15) * 15);
  for (const [s, e] of busy) {
    if (s - cursor >= min) gaps.push({ start: cursor, end: s });
    cursor = Math.max(cursor, e);
  }
  if (close - cursor >= min) gaps.push({ start: cursor, end: close });
  return gaps;
}
