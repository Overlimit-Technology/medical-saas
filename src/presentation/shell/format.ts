/** Hora local de Chile "10:30". */
export const chileTime = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** Fecha corta local de Chile "jue 13 nov". */
export const chileShortDate = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));

/** "Buenos días" / "Buenas tardes" / "Buenas noches" según la hora de Chile. */
export function greeting(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", hour12: false }).format(now));
  if (h >= 5 && h < 12) return "Buenos días";
  if (h >= 12 && h < 20) return "Buenas tardes";
  return "Buenas noches";
}

/** "Miércoles 12 de noviembre" (solo la primera letra en mayúscula). */
export const longToday = (now = new Date()) => {
  const text = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" })
    .format(now)
    .replace(",", "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
