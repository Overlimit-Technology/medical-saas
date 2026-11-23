// Proteccion basica del webhook publico: limite por IP y tope de tamano del cuerpo.
// El limite es por instancia (en memoria): frena inundaciones simples, no es un limite distribuido.
const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

export const MAX_WEBHOOK_BODY_BYTES = 3 * 1024 * 1024; // Meta documenta payloads de hasta 3 MB.

export function maxRequestsPerMinute() {
  const configured = Number(process.env.META_WEBHOOK_RATE_LIMIT_PER_MIN);
  return Number.isFinite(configured) && configured > 0 ? configured : 600;
}

export function isRateLimited(key: string, limit = maxRequestsPerMinute(), now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    Array.from(hits.entries()).forEach(([ip, times]) => {
      if (times.every((time: number) => now - time >= WINDOW_MS)) hits.delete(ip);
    });
  }
  return false;
}

export function resetRateLimit() {
  hits.clear();
}

export function clientIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}
