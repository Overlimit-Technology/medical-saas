/**
 * Fechas de tareas en hora de Chile, sin depender de la zona del servidor ni del navegador.
 * Grupos: Vencidas · Hoy · Esta semana · Más adelante · Sin fecha.
 */
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" });

export const chileDay = (d: Date | string) => fmt.format(typeof d === "string" ? new Date(d) : d);

export function addDays(dateStr: string, n: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}

/** Domingo de la semana de dateStr (la semana va de lunes a domingo). */
export function endOfWeek(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return addDays(dateStr, wd === 0 ? 0 : 7 - wd);
}

export type DueGroup = "vencidas" | "hoy" | "semana" | "despues" | "sinfecha";

export const GROUP_LABEL: Record<DueGroup, string> = {
  vencidas: "Vencidas",
  hoy: "Hoy",
  semana: "Esta semana",
  despues: "Más adelante",
  sinfecha: "Sin fecha",
};

export function dueGroup(dueAt: string | Date | null, dueHasTime: boolean, now: Date): DueGroup {
  if (!dueAt) return "sinfecha";
  const due = typeof dueAt === "string" ? new Date(dueAt) : dueAt;
  const today = chileDay(now);
  const day = chileDay(due);
  if (day < today) return "vencidas";
  if (day === today) return dueHasTime && due.getTime() < now.getTime() ? "vencidas" : "hoy";
  if (day <= endOfWeek(today)) return "semana";
  return "despues";
}
