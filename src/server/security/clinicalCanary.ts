import { prisma } from "@/lib/prisma";
import {
  CLINICAL_KEY_INVALID,
  CLINICAL_KEY_MISMATCH,
  CLINICAL_KEY_MISSING,
  ClinicalKeyError,
  clinicalKeyStatus,
  currentClinicalKeyId,
  decryptFieldDetailed,
  encryptField,
  previousClinicalKeyCount,
  setClinicalKeyMismatch,
} from "@/server/security/fieldCrypto";

/**
 * PS09 · Chequeo de salud del cifrado clínico.
 *
 * Descifra un registro de control (`CryptoCanary`, id "clinical") con la clave configurada:
 * - "ok": se descifra con la clave actual.
 * - "rotating": se descifra con una clave anterior (CLINICAL_DATA_KEY_PREVIOUS): se puede guardar; falta correr
 *   `scripts/rotate-clinical-key.ts`.
 * - "mismatch": no se descifra con ninguna: la clave no es la de los datos. No se guarda nada clínico.
 * - "missing" / "invalid": falta la clave o está mal escrita.
 *
 * Si todavía no hay registro de control, antes de crearlo se prueba con datos ya cifrados (una muestra de la ficha):
 * así una clave equivocada nunca queda «bendecida» como la buena.
 */
export type ClinicalCryptoStatus = "ok" | "rotating" | "mismatch" | "missing" | "invalid";

const CANARY_ID = "clinical";
const CANARY_TEXT = "zensya-canary-v1";
const CACHE_MS = 60_000;

let cache: { status: ClinicalCryptoStatus; at: number } | null = null;

export const CLINICAL_STATUS_MESSAGES: Record<ClinicalCryptoStatus, string> = {
  ok: "El cifrado de la ficha funciona con la clave actual.",
  rotating: "El cifrado funciona, pero hay datos con una clave anterior: falta terminar la rotación (scripts/rotate-clinical-key.ts).",
  mismatch: CLINICAL_KEY_MISMATCH,
  missing: CLINICAL_KEY_MISSING,
  invalid: CLINICAL_KEY_INVALID,
};

/** Una muestra de valores ya cifrados en la base (para el primer chequeo). */
async function sampleEncrypted(): Promise<string[]> {
  const [obs, bg, sched] = await Promise.all([
    prisma.observation.findFirst({ where: { valueString: { startsWith: "enc:" } }, select: { valueString: true }, orderBy: { createdAt: "desc" } }),
    prisma.patientBackground.findFirst({ where: { data: { startsWith: "enc:" } }, select: { data: true }, orderBy: { updatedAt: "desc" } }),
    prisma.crmScheduledMessage.findFirst({ where: { text: { startsWith: "enc:" } }, select: { text: true }, orderBy: { createdAt: "desc" } }),
  ]);
  return [obs?.valueString, bg?.data, sched?.text].filter((v): v is string => Boolean(v));
}

function readable(value: string): "current" | "previous" | "no" {
  try {
    return decryptFieldDetailed(value).current ? "current" : "previous";
  } catch {
    return "no";
  }
}

async function evaluate(): Promise<ClinicalCryptoStatus> {
  const config = clinicalKeyStatus();
  if (config !== "ok") return config;
  const keyId = currentClinicalKeyId()!;

  const row = await prisma.cryptoCanary.findUnique({ where: { id: CANARY_ID } });
  if (row) {
    try {
      const { plain, current } = decryptFieldDetailed(row.ciphertext);
      if (plain !== CANARY_TEXT) return "mismatch";
      return current ? "ok" : "rotating";
    } catch {
      return "mismatch";
    }
  }

  // Primer chequeo: la muestra de datos existentes tiene que leerse con alguna de las claves configuradas.
  const samples = await sampleEncrypted();
  const results = samples.map(readable);
  if (results.includes("no")) return "mismatch";
  setClinicalKeyMismatch(false);
  try {
    await prisma.cryptoCanary.create({ data: { id: CANARY_ID, keyVersion: keyId, ciphertext: encryptField(CANARY_TEXT) } });
  } catch {
    // Otro servidor lo creó al mismo tiempo: se vuelve a evaluar contra el suyo.
    return evaluateExisting();
  }
  return results.includes("previous") ? "rotating" : "ok";
}

async function evaluateExisting(): Promise<ClinicalCryptoStatus> {
  const row = await prisma.cryptoCanary.findUnique({ where: { id: CANARY_ID } });
  if (!row) return "mismatch";
  try {
    const { plain, current } = decryptFieldDetailed(row.ciphertext);
    return plain === CANARY_TEXT ? (current ? "ok" : "rotating") : "mismatch";
  } catch {
    return "mismatch";
  }
}

/** Estado del cifrado clínico (con caché de 1 minuto por servidor). Fija el bloqueo de escritura si no coincide. */
export async function clinicalCryptoStatus(options: { force?: boolean } = {}): Promise<ClinicalCryptoStatus> {
  if (!options.force && cache && Date.now() - cache.at < CACHE_MS) return cache.status;
  const status = await evaluate();
  setClinicalKeyMismatch(status === "mismatch");
  cache = { status, at: Date.now() };
  return status;
}

/** Antes de guardar datos clínicos: lanza ClinicalKeyError (→ 503) si la clave falta, es inválida o no coincide. */
export async function ensureClinicalKeyReady(): Promise<void> {
  const status = await clinicalCryptoStatus();
  if (status === "ok" || status === "rotating") return;
  const code = status === "missing" ? "KEY_MISSING" : status === "invalid" ? "KEY_INVALID" : "KEY_MISMATCH";
  throw new ClinicalKeyError(CLINICAL_STATUS_MESSAGES[status], code);
}

/** Resumen para el chequeo de salud y la consola (sin nada de la clave). */
export async function clinicalCryptoHealth() {
  const status = await clinicalCryptoStatus({ force: true });
  return {
    status,
    ok: status === "ok" || status === "rotating",
    message: CLINICAL_STATUS_MESSAGES[status],
    previousKeys: previousClinicalKeyCount(),
    checkedAt: new Date().toISOString(),
  };
}

/** Lo usa la rotación al terminar: deja el registro de control con la clave actual. */
export async function refreshClinicalCanary() {
  const keyId = currentClinicalKeyId();
  if (!keyId) throw new ClinicalKeyError(CLINICAL_KEY_MISSING, "KEY_MISSING");
  setClinicalKeyMismatch(false);
  const ciphertext = encryptField(CANARY_TEXT);
  await prisma.cryptoCanary.upsert({
    where: { id: CANARY_ID },
    create: { id: CANARY_ID, keyVersion: keyId, ciphertext },
    update: { keyVersion: keyId, ciphertext },
  });
  cache = null;
}

/** Solo pruebas: olvida la caché. */
export function resetClinicalCryptoCache() {
  cache = null;
}
