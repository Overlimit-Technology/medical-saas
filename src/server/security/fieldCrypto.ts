/**
 * Cifrado de campos sensibles de la ficha (notas, anamnesis, antecedentes, mensajes programados).
 * AES-256-GCM con la clave de CLINICAL_DATA_KEY (32 bytes en base64), que vive solo en variables de
 * entorno: nunca en el repositorio.
 *
 * Formatos:
 * - "enc:v2:<kid>:<iv>.<tag>.<datos>" (base64url) <- el que se escribe hoy (PS09). `kid` es la versión de la
 *   clave: los primeros 8 caracteres hex del SHA-256 de la clave (identifica cuál se usó sin revelarla).
 * - "enc:v1:<iv>.<tag>.<datos>"                   <- solo lectura: se prueba con la clave actual y las anteriores.
 * - sin prefijo: texto heredado, se devuelve tal cual (se cifra la próxima vez que se guarda).
 *
 * Rotación (PS09): la clave nueva va en CLINICAL_DATA_KEY y las anteriores en CLINICAL_DATA_KEY_PREVIOUS
 * (separadas por coma), que solo sirven para descifrar. `scripts/rotate-clinical-key.ts` vuelve a cifrar todo
 * con la clave nueva; después se retira la anterior. Si la clave no coincide con los datos ya cifrados (el
 * registro de control no se descifra), la app no guarda nada clínico: ver `clinicalCanary.ts`.
 *
 * Nada de la clave ni de los datos va a los logs ni a los mensajes de error.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const PREFIX_V1 = "enc:v1:";
const PREFIX_V2 = "enc:v2:";
const PREFIX_ANY = "enc:";

/** Mensajes que ve el equipo. Nombran la variable para que el administrador sepa qué configurar. */
export const CLINICAL_KEY_MISSING =
  "No se guardó: falta la clave de cifrado de la ficha (CLINICAL_DATA_KEY). Avísale al administrador de Zensya; sin ella la ficha no guarda datos clínicos.";
export const CLINICAL_KEY_INVALID =
  "No se guardó: la clave de cifrado de la ficha (CLINICAL_DATA_KEY) no es válida. Debe ser de 32 bytes en base64. Avísale al administrador de Zensya.";
export const CLINICAL_KEY_PREVIOUS_INVALID =
  "No se guardó: una de las claves anteriores de la ficha (CLINICAL_DATA_KEY_PREVIOUS) no es válida. Deben ser de 32 bytes en base64, separadas por coma. Avísale al administrador de Zensya.";
export const CLINICAL_KEY_MISMATCH =
  "No se guardó: la clave de cifrado de la ficha (CLINICAL_DATA_KEY) no coincide con la de los datos ya guardados. Avísale al administrador de Zensya; hasta corregirla la ficha no guarda datos clínicos.";
export const CLINICAL_KEY_UNREADABLE =
  "No se puede leer un dato de la ficha: se cifró con una clave que este servidor no tiene. Avísale al administrador de Zensya.";

export type ClinicalKeyCode = "KEY_MISSING" | "KEY_INVALID" | "KEY_MISMATCH" | "KEY_UNREADABLE";

/** Error de configuración de la clave: las rutas lo responden con 503 y el aviso para el equipo. */
export class ClinicalKeyError extends Error {
  constructor(
    message: string,
    readonly code: ClinicalKeyCode,
  ) {
    super(message);
    this.name = "ClinicalKeyError";
  }
}

/**
 * 32 bytes en base64 estándar (44 caracteres con un "=", o 43 si al copiarla se perdió el "=") o base64url (43 sin
 * relleno). Cualquier otra cosa es inválida con un error explícito: Buffer.from(…, "base64") aceptaría basura en silencio.
 */
export function parseClinicalKey(raw: string | undefined | null): Buffer | null {
  const value = (raw ?? "").trim();
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(value) && !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const standard = value.replace(/-/g, "+").replace(/_/g, "/").slice(0, 43);
  const bytes = Buffer.from(standard, "base64");
  if (bytes.length !== 32) return null;
  // Canónica: el último carácter no puede traer bits de más (dos textos distintos no deben dar la misma clave).
  return bytes.toString("base64").slice(0, 43) === standard ? bytes : null;
}

/** Versión de una clave: 8 hex del SHA-256 (no sirve para reconstruirla). */
export function clinicalKeyId(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}

type KeyEntry = { id: string; key: Buffer };
type Keyring = { current: KeyEntry; previous: KeyEntry[] };

function previousRaw(): string[] {
  return (process.env.CLINICAL_DATA_KEY_PREVIOUS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Estado de la configuración, sin revelar la clave. "invalid" incluye una clave anterior mal escrita. */
export function clinicalKeyStatus(): "ok" | "missing" | "invalid" {
  const raw = process.env.CLINICAL_DATA_KEY?.trim();
  if (!raw) return "missing";
  if (!parseClinicalKey(raw)) return "invalid";
  if (previousRaw().some((p) => !parseClinicalKey(p))) return "invalid";
  return "ok";
}

function keyring(): Keyring {
  const raw = process.env.CLINICAL_DATA_KEY?.trim();
  if (!raw) throw new ClinicalKeyError(CLINICAL_KEY_MISSING, "KEY_MISSING");
  const current = parseClinicalKey(raw);
  if (!current) throw new ClinicalKeyError(CLINICAL_KEY_INVALID, "KEY_INVALID");
  const previous: KeyEntry[] = [];
  for (const p of previousRaw()) {
    const key = parseClinicalKey(p);
    if (!key) throw new ClinicalKeyError(CLINICAL_KEY_PREVIOUS_INVALID, "KEY_INVALID");
    previous.push({ id: clinicalKeyId(key), key });
  }
  return { current: { id: clinicalKeyId(current), key: current }, previous };
}

/** Versión de la clave actual (null si falta o es inválida). */
export function currentClinicalKeyId(): string | null {
  try {
    return keyring().current.id;
  } catch {
    return null;
  }
}

export function previousClinicalKeyCount(): number {
  return previousRaw().length;
}

// ---------- Estado del registro de control (lo fija clinicalCanary.ts) ----------

let mismatch = false;
/** Si el registro de control no se descifra con ninguna clave, no se cifra nada nuevo. */
export function setClinicalKeyMismatch(value: boolean) {
  mismatch = value;
}

function encryptWith(entry: KeyEntry, plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", entry.key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX_V2}${entry.id}:${iv.toString("base64url")}.${tag.toString("base64url")}.${data.toString("base64url")}`;
}

function decryptWith(key: Buffer, body: string) {
  const [iv, tag, data] = body.split(".");
  if (!iv || !tag || data === undefined) throw new Error("Formato cifrado inválido.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function encryptField(plain: string): string {
  if (!plain) return plain;
  const { current } = keyring();
  if (mismatch) throw new ClinicalKeyError(CLINICAL_KEY_MISMATCH, "KEY_MISMATCH");
  return encryptWith(current, plain);
}

/** Descifra y dice con qué clave (para la rotación y el registro de control). */
export function decryptFieldDetailed(value: string): { plain: string; keyId: string; current: boolean } {
  const ring = keyring();
  const all = [ring.current, ...ring.previous];
  if (value.startsWith(PREFIX_V2)) {
    const rest = value.slice(PREFIX_V2.length);
    const sep = rest.indexOf(":");
    const kid = sep > 0 ? rest.slice(0, sep) : "";
    const entry = all.find((k) => k.id === kid);
    if (!entry) throw new ClinicalKeyError(CLINICAL_KEY_UNREADABLE, "KEY_UNREADABLE");
    // Un valor alterado falla la autenticación de GCM y lanza.
    return { plain: decryptWith(entry.key, rest.slice(sep + 1)), keyId: entry.id, current: entry.id === ring.current.id };
  }
  if (value.startsWith(PREFIX_V1)) {
    const body = value.slice(PREFIX_V1.length);
    for (const entry of all) {
      try {
        return { plain: decryptWith(entry.key, body), keyId: entry.id, current: false };
      } catch {
        // Probar la siguiente clave.
      }
    }
    throw new ClinicalKeyError(CLINICAL_KEY_UNREADABLE, "KEY_UNREADABLE");
  }
  return { plain: value, keyId: "", current: false };
}

export function decryptField(value: string | null | undefined): string {
  if (!value) return "";
  if (!value.startsWith(PREFIX_ANY)) return value;
  return decryptFieldDetailed(value).plain;
}

export const isEncrypted = (value: string | null | undefined) => Boolean(value?.startsWith(PREFIX_V1) || value?.startsWith(PREFIX_V2));

/** ¿Hay que volver a cifrarlo con la clave actual? (v1, o v2 de una clave anterior). Texto plano no se toca. */
export function needsReencrypt(value: string | null | undefined): boolean {
  if (!value || !isEncrypted(value)) return false;
  if (value.startsWith(PREFIX_V1)) return true;
  const id = currentClinicalKeyId();
  return !id || !value.startsWith(`${PREFIX_V2}${id}:`);
}

/** Vuelve a cifrar con la clave actual. Lanza si no se puede descifrar (y entonces no se sobrescribe). */
export function reencryptField(value: string): string {
  const { plain } = decryptFieldDetailed(value);
  return encryptWith(keyring().current, plain);
}
