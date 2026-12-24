/**
 * Respuestas automáticas de la bandeja (fase 3 · bloque 1): una palabra clave manda su respuesta; fuera del
 * horario de atención manda la respuesta de «fuera de horario». Función pura: no envía nada ni lee la base.
 */
export type KeywordReply = { keyword: string; reply: string };

export type AutoReplyConfig = {
  keywords: KeywordReply[];
  afterHours: { enabled: boolean; from: string; to: string; reply: string };
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Quita tildes y pasa a minúsculas, para que «Cita» y «citá» coincidan. */
export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Minutos desde medianoche en hora de Chile. */
export function chileMinutesAt(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export function isOutsideHours(date: Date, from: string, to: string): boolean {
  if (!HHMM.test(from) || !HHMM.test(to)) return false;
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const now = chileMinutesAt(date);
  const a = toMin(from);
  const b = toMin(to);
  const inside = a <= b ? now >= a && now < b : now >= a || now < b; // admite horario que cruza medianoche
  return !inside;
}

/**
 * Devuelve la respuesta que corresponde o null si no hay ninguna. La palabra clave gana al horario.
 * `closed`: si la sede está cerrada ahora según sus días y horario; sin ese dato, se usan las horas guardadas aquí.
 */
export function pickAutoReply(text: string, now: Date, config: AutoReplyConfig, closed?: boolean): string | null {
  const body = normalizeText(text);
  if (body) {
    for (const k of config.keywords) {
      const word = normalizeText(k.keyword);
      if (word && body.includes(word)) return k.reply;
    }
  }
  if (config.afterHours.enabled && (closed ?? isOutsideHours(now, config.afterHours.from, config.afterHours.to))) return config.afterHours.reply;
  return null;
}
