/** Día calendario en Chile (AAAA-MM-DD), para cortar turnos y reportes por día. */
export function chileDayKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
