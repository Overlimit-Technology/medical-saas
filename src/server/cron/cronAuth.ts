import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Autenticación común de `/api/cron/*` (Fase 0.2).
 * Acepta `Authorization: Bearer <CRON_SECRET>` (lo que envía Vercel Cron) y `x-cron-secret: <CRON_SECRET>`
 * (programadores externos antiguos). Sin `CRON_SECRET` definido nadie entra.
 */
export function isCronAuthorized(headers: Headers, secret = process.env.CRON_SECRET): boolean {
  if (!secret) return false;
  const auth = headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const legacy = headers.get("x-cron-secret") ?? "";
  return safeEqual(bearer, secret) || safeEqual(legacy, secret);
}

/** Devuelve la respuesta 401 si la petición no trae el secreto del cron; `null` si puede seguir. */
export function assertCronAuth(req: Request): NextResponse | null {
  if (isCronAuthorized(req.headers)) return null;
  return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
}

function safeEqual(given: string, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
