import { createHmac, timingSafeEqual } from "node:crypto";
import { addDaysToDateString, chileDateString, chileStartOfDay } from "@/lib/chileTime";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";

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

/** Origen para los enlaces de correos y mensajes. `localhost` solo en desarrollo: en producción nunca. */
export function publicAppUrl() {
  const origin = configuredAppOrigin();
  if (origin) return origin;
  if (process.env.NODE_ENV === "production") throw new Error("Falta APP_PUBLIC_URL: no se pueden armar enlaces públicos.");
  return "http://localhost:3000";
}

export const actionLinkUrl = (token: string) => `${publicAppUrl()}/cita/${token}`;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Botón del correo con el enlace (PA02/PA15). */
export function actionLinkHtml(url: string) {
  const u = escapeHtml(url);
  return `<div style="margin:24px 0 8px;text-align:center"><a href="${u}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Confirmar, cancelar o cambiar la hora</a></div><p style="font-size:12px;color:#64748b;text-align:center">Si el botón no funciona, copia este enlace: ${u}</p>`;
}

/** PA15 · Enlace para el día de una cita (correo de confirmación): vale hasta el final de ese día en Chile. */
export function dayActionLink(input: { clinicId: string; patientId: string; startAt: Date }) {
  const d = chileDateString(input.startAt);
  const exp = Math.floor(chileStartOfDay(addDaysToDateString(d, 1)).getTime() / 1000);
  return actionLinkUrl(createActionToken({ c: input.clinicId, p: input.patientId, d, exp }));
}
