/**
 * Rotación de la clave de credenciales (CREDENTIALS_ENCRYPTION_KEY), la que cifra los secretos del 2FA
 * y los tokens de Meta (src/lib/secretBox.ts).
 *
 * Cómo rotar:
 *   1. Clave nueva en CREDENTIALS_ENCRYPTION_KEY con un id nuevo en CREDENTIALS_ENCRYPTION_KEY_ID (p. ej. k2) y la
 *      anterior en CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS como `k1:<clave anterior>` (solo sirve para leer).
 *   2. Este script vuelve a cifrar con la clave actual todo lo que tenga otro id (o el formato v1).
 *   3. Sin pendientes ni ilegibles, se puede retirar CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS.
 *
 * - Por defecto es una SIMULACIÓN; para escribir: `--apply`. Idempotente y reanudable.
 * - Cada fila se actualiza con condición (el valor no cambió mientras tanto).
 * - Lo que no se puede leer con ninguna clave no se toca: se lista por id.
 * - Nunca imprime claves ni secretos.
 *
 * Uso:
 *   npx tsx scripts/rotate-credentials-key.ts            # simulación
 *   npx tsx scripts/rotate-credentials-key.ts --apply    # escribe
 */
import { prisma } from "@/lib/prisma";
import { checkEncryptionKey, decryptSecret, encryptSecret } from "@/lib/secretBox";

type Column = { table: string; column: string; key: string };

const COLUMNS: Column[] = [
  { table: "UserTotp", column: "secret", key: "userId" },
  { table: "MetaConnection", column: "accessTokenEnc", key: "id" },
  { table: "MetaConnection", column: "twoStepPinEnc", key: "id" },
];

export function needsCredentialReencrypt(value: string, currentId: string): boolean {
  if (value.startsWith("enc:v1:")) return true;
  if (!value.startsWith("enc:v2:")) return false;
  const rest = value.slice("enc:v2:".length);
  return rest.slice(0, rest.indexOf(":")) !== currentId;
}

export async function rotateCredentialsKey(options: { apply: boolean; log?: (line: string) => void }) {
  const log = options.log ?? (() => undefined);
  const currentId = process.env.CREDENTIALS_ENCRYPTION_KEY_ID?.trim() || "k1";
  const totals = { scanned: 0, pending: 0, rotated: 0, unreadable: 0, skipped: 0 };
  const unreadable: string[] = [];

  for (const col of COLUMNS) {
    const t = `"${col.table}"`;
    const c = `"${col.column}"`;
    const k = `"${col.key}"`;
    const rows = await prisma.$queryRawUnsafe<Array<{ id: string; value: string }>>(
      `select ${k} as id, ${c} as value from ${t} where ${c} like 'enc:%' order by ${k} asc`,
    );
    let pending = 0;
    let rotated = 0;
    for (const row of rows) {
      totals.scanned++;
      if (!needsCredentialReencrypt(row.value, currentId)) continue;
      pending++;
      totals.pending++;
      let next: string;
      try {
        const plain = decryptSecret(row.value);
        if (plain === null) continue;
        next = encryptSecret(plain);
      } catch {
        totals.unreadable++;
        unreadable.push(`${col.table}.${col.column}#${row.id}`);
        continue;
      }
      if (!options.apply) continue;
      const written = await prisma.$executeRawUnsafe(`update ${t} set ${c} = $1 where ${k} = $2 and ${c} = $3`, next, row.id, row.value);
      if (written) {
        rotated++;
        totals.rotated++;
      } else totals.skipped++;
    }
    log(`- ${col.table}.${col.column}: ${rows.length} cifrados, ${pending} por rotar, ${rotated} rotados`);
  }
  return { currentId, totals, unreadable };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const check = checkEncryptionKey();
  if (!check.ok) {
    console.error(check.message);
    process.exit(1);
  }
  const { currentId, totals, unreadable } = await rotateCredentialsKey({ apply, log: (l) => console.log(l) });
  console.log(`${apply ? "ROTACIÓN" : "SIMULACIÓN (usa --apply para escribir)"} · clave actual «${currentId}»`);
  console.log(`Total: ${JSON.stringify(totals)}`);
  if (unreadable.length) {
    console.log(`${unreadable.length} valores no se pudieron leer y NO se tocaron:`);
    for (const id of unreadable) console.log(`  ${id}`);
    process.exit(2);
  }
  if (apply && totals.pending === totals.rotated + totals.skipped) {
    console.log("Todo quedó con la clave actual. Ya se puede retirar CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS.");
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/rotate-credentials-key.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
