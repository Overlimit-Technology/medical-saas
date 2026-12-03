/**
 * Cifrado de campos sensibles de la ficha (notas, anamnesis, firmas, grabaciones, fotos).
 * AES-256-GCM con la clave de CLINICAL_DATA_KEY (32 bytes en base64), que vive solo en variables de
 * entorno: nunca en el repositorio. Formato: "enc:v1:<iv>.<tag>.<datos>" en base64url.
 *
 * Los valores sin el prefijo se devuelven tal cual al leer, asi los datos anteriores al cifrado siguen
 * funcionando y se cifran la proxima vez que se guardan.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const PREFIX = "enc:v1:";

/** Mensajes que ve el equipo. Nombran la variable para que el administrador sepa qué configurar. */
export const CLINICAL_KEY_MISSING =
  "No se guardó: falta la clave de cifrado de la ficha (CLINICAL_DATA_KEY). Avísale al administrador de Zensya; sin ella la ficha no guarda datos clínicos.";
export const CLINICAL_KEY_INVALID =
  "No se guardó: la clave de cifrado de la ficha (CLINICAL_DATA_KEY) no es válida. Debe ser de 32 bytes en base64. Avísale al administrador de Zensya.";

/** Estado de la clave, sin revelarla. Lo usa Configuración → Seguridad. */
export function clinicalKeyStatus(): "ok" | "missing" | "invalid" {
  const raw = process.env.CLINICAL_DATA_KEY?.trim();
  if (!raw) return "missing";
  return Buffer.from(raw, "base64").length === 32 ? "ok" : "invalid";
}

function key(): Buffer {
  const status = clinicalKeyStatus();
  if (status === "missing") throw new Error(CLINICAL_KEY_MISSING);
  if (status === "invalid") throw new Error(CLINICAL_KEY_INVALID);
  return Buffer.from(process.env.CLINICAL_DATA_KEY!.trim(), "base64");
}

export function encryptField(plain: string): string {
  if (!plain) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${data.toString("base64url")}`;
}

export function decryptField(value: string | null | undefined): string {
  if (!value) return "";
  if (!value.startsWith(PREFIX)) return value;
  const [iv, tag, data] = value.slice(PREFIX.length).split(".");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export const isEncrypted = (value: string | null | undefined) => Boolean(value?.startsWith(PREFIX));
