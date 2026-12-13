import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Límite de solicitudes compartido entre instancias (auditoría P1 #8).
 *
 * - Ventana fija: cuenta las solicitudes de una clave en el tramo `[floor(now/windowMs)*windowMs, +windowMs)`.
 *   El contador vive en Postgres (`RateLimitHit`), así que todas las instancias de Vercel ven el mismo número.
 * - La clave se guarda como HMAC (con SESSION_SECRET): la tabla no guarda IPs ni ids en claro.
 * - Si Postgres falla, cae al contador en memoria de la instancia (el comportamiento anterior) en vez de
 *   bloquear o dejar pasar todo.
 * - Las filas vencidas se borran de a poco (1 de cada ~200 llamadas), sin cron.
 */

const memory = new Map<string, number[]>();

export function rateLimitWindowStart(now: number, windowMs: number) {
  return Math.floor(now / windowMs) * windowMs;
}

export function hashRateLimitKey(key: string) {
  const pepper = process.env.SESSION_SECRET || "zensya-rate-limit";
  return createHmac("sha256", pepper).update(key).digest("hex").slice(0, 40);
}

/** Respaldo en memoria (ventana deslizante), igual al limitador anterior. */
export function memoryRateLimited(key: string, windowMs: number, max: number, now = Date.now()) {
  const recent = (memory.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    memory.set(key, recent);
    return true;
  }
  recent.push(now);
  memory.set(key, recent);
  if (memory.size > 5000) {
    memory.forEach((times, k) => {
      if (times.every((time) => now - time > 10 * 60_000)) memory.delete(k);
    });
  }
  return false;
}

let lastCleanup = 0;
let lastErrorLog = 0;

function maybeCleanup(now: number) {
  if (Math.random() > 0.005 && now - lastCleanup < 10 * 60_000) return;
  lastCleanup = now;
  prisma.$executeRaw`DELETE FROM "RateLimitHit" WHERE "expiresAt" < ${new Date(now)}`.catch(() => undefined);
}

/**
 * Suma una solicitud a `key` y responde si ya pasó el máximo de la ventana.
 * `key` debe incluir el tipo de acción (por ejemplo `book:203.0.113.7` o `ai:userId`).
 */
export async function isRateLimitedShared(key: string, windowMs: number, max: number, now = Date.now()): Promise<boolean> {
  const start = rateLimitWindowStart(now, windowMs);
  const hashed = hashRateLimitKey(key);
  try {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimitHit" ("key", "windowStart", "count", "expiresAt")
      VALUES (${hashed}, ${new Date(start)}, 1, ${new Date(start + windowMs)})
      ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitHit"."count" + 1
      RETURNING "count"`;
    maybeCleanup(now);
    return Number(rows[0]?.count ?? 0) > max;
  } catch (error) {
    // Un aviso por minuto como máximo, para no llenar los logs si la base cae.
    if (now - lastErrorLog > 60_000) {
      lastErrorLog = now;
      const message = error instanceof Error ? error.message.split("\n").filter(Boolean).pop() : String(error);
      console.error("[rate-limit] Postgres no respondió, uso el contador en memoria:", message);
    }
    return memoryRateLimited(key, windowMs, max, now);
  }
}
