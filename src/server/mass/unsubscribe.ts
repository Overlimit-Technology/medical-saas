import { createHmac, timingSafeEqual } from "crypto";

/**
 * Enlace de baja de los envíos masivos: un token firmado con el id del paciente. No vence: la ley
 * pide que la persona pueda darse de baja siempre (Ley 19.496 art. 28 B).
 */

function secret() {
  const value = process.env.UNSUBSCRIBE_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (!value) throw new Error("Falta SESSION_SECRET para firmar los enlaces de baja.");
  return value;
}

const sign = (patientId: string) => createHmac("sha256", secret()).update(`baja:${patientId}`).digest("base64url").slice(0, 32);

export function unsubscribeToken(patientId: string) {
  return `${Buffer.from(patientId).toString("base64url")}.${sign(patientId)}`;
}

/** El id del paciente si el token es válido; si no, null. */
export function readUnsubscribeToken(token: string): string | null {
  const [idPart, signature] = token.split(".");
  if (!idPart || !signature) return null;
  const patientId = Buffer.from(idPart, "base64url").toString();
  if (!/^[a-z0-9]{10,40}$/i.test(patientId)) return null;
  const expected = Buffer.from(sign(patientId));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? patientId : null;
}
