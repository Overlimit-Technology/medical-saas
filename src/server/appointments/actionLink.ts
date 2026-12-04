import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * PA02 · Enlace firmado del recordatorio: un paciente, una sede y un día (todas sus citas de ese día).
 * Sin estado en la base: HMAC-SHA256 con una clave derivada de SESSION_SECRET (separada por propósito).
 * Vence al inicio de la última cita del día; cada acción además se rechaza si esa cita ya empezó.
 * No lleva datos personales: solo ids y el día.
 */
export type ActionLinkPayload = { c: string; p: string; d: string; exp: number };

function key() {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) throw new Error("Falta SESSION_SECRET para firmar el enlace de la cita.");
  return createHmac("sha256", secret).update("zensya:appointment-action:v1").digest();
}

const sign = (body: string) => createHmac("sha256", key()).update(body).digest("base64url");

export function createActionToken(payload: ActionLinkPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Devuelve el contenido si la firma es válida y no venció; si no, null (sin decir por qué). */
export function readActionToken(token: string, now = Date.now()): ActionLinkPayload | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  let expected: Buffer;
  try {
    expected = Buffer.from(sign(body), "base64url");
  } catch {
    return null;
  }
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ActionLinkPayload;
    if (typeof data.c !== "string" || typeof data.p !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.d) || typeof data.exp !== "number") return null;
    if (data.exp * 1000 <= now) return null;
    return data;
  } catch {
    return null;
  }
}

export function publicAppUrl() {
  return (process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
}

export const actionLinkUrl = (token: string) => `${publicAppUrl()}/cita/${token}`;
