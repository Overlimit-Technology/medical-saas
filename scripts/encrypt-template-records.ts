/**
 * Cifra lo escrito en las fichas con plantilla (ClinicalRecordValue.value) que quedó en texto plano.
 * Desde esta versión lo nuevo se guarda cifrado; esto pone al día lo anterior.
 *
 * - Por defecto es una SIMULACIÓN: cuenta y no escribe nada. Para escribir: `--apply`.
 * - Se puede cortar y volver a correr: solo toca lo que sigue en texto plano.
 * - Cada fila se actualiza solo si no cambió mientras tanto, y después de comprobar que lo cifrado se lee igual.
 * - Nunca imprime los datos ni la clave.
 *
 * Correrlo después de publicar la versión que lee ambos formatos, con respaldo de la base.
 *
 *   npx tsx scripts/encrypt-template-records.ts
 *   npx tsx scripts/encrypt-template-records.ts --apply
 */
import { prisma } from "@/lib/prisma";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { currentClinicalKeyId, decryptField, encryptField } from "@/server/security/fieldCrypto";

const BATCH = 200;

export async function encryptTemplateRecords(options: { apply: boolean; clinicId?: string }) {
  await ensureClinicalKeyReady();
  const totals = { pending: 0, encrypted: 0, skipped: 0 };
  let cursor = "";
  for (;;) {
    const rows = await prisma.clinicalRecordValue.findMany({
      where: { id: { gt: cursor }, value: { not: "" }, NOT: { value: { startsWith: "enc:" } }, ...(options.clinicId ? { clinicalRecord: { clinicId: options.clinicId } } : {}) },
      select: { id: true, value: true },
      orderBy: { id: "asc" },
      take: BATCH,
    });
    if (!rows.length) return totals;
    cursor = rows[rows.length - 1].id;
    totals.pending += rows.length;
    if (!options.apply) continue;
    for (const row of rows) {
      const sealed = encryptField(row.value);
      if (decryptField(sealed) !== row.value) throw new Error(`Lo cifrado no se lee igual (fila ${row.id}). No se escribió.`);
      const { count } = await prisma.clinicalRecordValue.updateMany({ where: { id: row.id, value: row.value }, data: { value: sealed } });
      if (count) totals.encrypted++;
      else totals.skipped++;
    }
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  console.log(`${apply ? "CIFRADO" : "SIMULACIÓN (usa --apply para escribir)"} · clave versión ${currentClinicalKeyId()}`);
  console.log(JSON.stringify(await encryptTemplateRecords({ apply })));
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/encrypt-template-records.ts")) {
  main()
    .catch((error) => {
      console.error("No se pudo terminar:", error instanceof Error ? error.message : "error desconocido");
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
