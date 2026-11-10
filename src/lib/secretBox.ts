import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Cifrado en reposo para credenciales de terceros (tokens de Meta, PIN de WhatsApp).
//
// Formatos:
// - "enc:v2:<keyId>:" + base64(iv[12] | authTag[16] | ciphertext)   <- el que se escribe hoy.
// - "enc:v1:" + base64(iv | authTag | ciphertext)                   <- solo lectura (clave derivada con SHA-256).
// - sin prefijo: texto plano heredado, se devuelve tal cual.
//
// Rotacion de clave sin romper nada:
//   1. Define la clave nueva en CREDENTIALS_ENCRYPTION_KEY con otro CREDENTIALS_ENCRYPTION_KEY_ID.
//   2. Mueve la anterior a CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS="k1:<clave>,k0:<clave>".
//   3. Lo nuevo se cifra con la clave nueva; lo viejo se sigue leyendo con su id.
//   4. Vuelve a guardar lo viejo (reconectar o re-cifrar) y retira la clave anterior.
const PREFIX_V1 = "enc:v1:";
const PREFIX_V2 = "enc:v2:";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;

export type SecretBoxErrorCode = "KEY_MISSING" | "KEY_INVALID" | "KEY_UNKNOWN" | "DECRYPT_FAILED";

export class SecretBoxError extends Error {
  constructor(
    message: string,
    readonly code: SecretBoxErrorCode
  ) {
    super(message);
    this.name = "SecretBoxError";
  }
}

const KEY_HELP =
  "Genera una con: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"";

// La clave debe ser de 32 bytes aleatorios en base64 (43/44 caracteres) o hex (64 caracteres).
export function parseEncryptionKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  if (/^[A-Za-z0-9+/_-]{43}={0,1}$/.test(value)) {
    const bytes = Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (bytes.length === 32) return bytes;
  }
  return null;
}

type Keyring = { currentId: string; keys: Map<string, Buffer>; rawCurrent: string };

function loadKeyring(): Keyring {
  const rawCurrent = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!rawCurrent) {
    throw new SecretBoxError(
      `Falta CREDENTIALS_ENCRYPTION_KEY en el entorno: no se pueden guardar ni leer credenciales de Meta. ${KEY_HELP}`,
      "KEY_MISSING"
    );
  }
  const currentKey = parseEncryptionKey(rawCurrent);
  if (!currentKey) {
    throw new SecretBoxError(
      `CREDENTIALS_ENCRYPTION_KEY debe ser de 32 bytes aleatorios en base64 o hex (64 caracteres). ${KEY_HELP}`,
      "KEY_INVALID"
    );
  }
  const currentId = process.env.CREDENTIALS_ENCRYPTION_KEY_ID?.trim() || "k1";
  if (!KEY_ID_PATTERN.test(currentId)) {
    throw new SecretBoxError(
      "CREDENTIALS_ENCRYPTION_KEY_ID solo admite letras, numeros, guion y guion bajo (maximo 16).",
      "KEY_INVALID"
    );
  }

  const keys = new Map<string, Buffer>([[currentId, currentKey]]);
  const previous = process.env.CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS?.trim();
  if (previous) {
    for (const part of previous.split(",")) {
      const separator = part.indexOf(":");
      const id = part.slice(0, separator).trim();
      const key = separator > 0 ? parseEncryptionKey(part.slice(separator + 1)) : null;
      if (!KEY_ID_PATTERN.test(id) || !key) {
        throw new SecretBoxError(
          "CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS debe tener el formato id:clave,id2:clave2 con claves de 32 bytes.",
          "KEY_INVALID"
        );
      }
      if (!keys.has(id)) keys.set(id, key);
    }
  }
  return { currentId, keys, rawCurrent };
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return Boolean(value && (value.startsWith(PREFIX_V2) || value.startsWith(PREFIX_V1)));
}

export function encryptSecret(plain: string): string {
  const { currentId, keys } = loadKeyring();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", keys.get(currentId) as Buffer, iv);
  cipher.setAAD(Buffer.from(`${PREFIX_V2}${currentId}`));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX_V2}${currentId}:${Buffer.concat([iv, tag, ciphertext]).toString("base64")}`;
}

function open(key: Buffer, data: Buffer, aad: Buffer | null) {
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  if (aad) decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

// Devuelve null si no hay valor. Lanza SecretBoxError (con mensaje accionable) si no se puede leer.
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;

  if (stored.startsWith(PREFIX_V2)) {
    const rest = stored.slice(PREFIX_V2.length);
    const separator = rest.indexOf(":");
    const keyId = rest.slice(0, separator);
    const { keys } = loadKeyring();
    const key = separator > 0 ? keys.get(keyId) : undefined;
    if (!key) {
      throw new SecretBoxError(
        `La credencial esta cifrada con la clave "${keyId}", que ya no esta configurada. Agregala a CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS o reconecta la sede.`,
        "KEY_UNKNOWN"
      );
    }
    try {
      return open(key, Buffer.from(rest.slice(separator + 1), "base64"), Buffer.from(`${PREFIX_V2}${keyId}`));
    } catch {
      throw new SecretBoxError(
        "No se pudo descifrar la credencial guardada (dato danado o clave incorrecta). Reconecta la sede.",
        "DECRYPT_FAILED"
      );
    }
  }

  if (stored.startsWith(PREFIX_V1)) {
    // v1 derivaba la clave con SHA-256 del texto de CREDENTIALS_ENCRYPTION_KEY.
    const { rawCurrent } = loadKeyring();
    try {
      return open(createHash("sha256").update(rawCurrent).digest(), Buffer.from(stored.slice(PREFIX_V1.length), "base64"), null);
    } catch {
      throw new SecretBoxError(
        "No se pudo descifrar la credencial guardada (dato danado o clave incorrecta). Reconecta la sede.",
        "DECRYPT_FAILED"
      );
    }
  }

  // Valores guardados antes del cifrado quedan como texto plano y se devuelven tal cual.
  return stored;
}

// Diagnostico sin lanzar: sirve para mostrar el problema en Configuracion.
export function checkEncryptionKey(): { ok: true } | { ok: false; code: SecretBoxErrorCode; message: string } {
  try {
    loadKeyring();
    return { ok: true };
  } catch (error) {
    if (error instanceof SecretBoxError) return { ok: false, code: error.code, message: error.message };
    throw error;
  }
}

// Ultimos 4 caracteres para que el admin reconozca que token quedo guardado.
export function secretHint(stored: string | null | undefined): string | null {
  const plain = decryptSecret(stored);
  if (!plain) return null;
  return plain.length > 8 ? plain.slice(-4) : null;
}
