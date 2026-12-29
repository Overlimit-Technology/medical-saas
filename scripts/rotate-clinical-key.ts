/**
 * PS09 · Rotación de la clave de cifrado clínico (CLINICAL_DATA_KEY).
 *
 * Vuelve a cifrar con la clave ACTUAL todo lo que esté cifrado con una clave anterior (o en el formato v1 sin
 * versión). Las claves anteriores van en CLINICAL_DATA_KEY_PREVIOUS (separadas por coma) y solo sirven para leer.
 *
 * - Por defecto es una SIMULACIÓN: cuenta qué cambiaría y no escribe nada. Para escribir: `--apply`.
 * - Idempotente y reanudable: solo toca valores que lo necesitan; si se corta, se vuelve a correr y sigue.
 * - Cada fila se actualiza con condición (el valor no cambió mientras tanto), así no pisa un guardado en curso.
 * - Un valor que no se puede descifrar con ninguna clave NO se sobrescribe: se cuenta como «ilegible».
 * - Nunca imprime la clave ni los datos: solo ids y conteos.
 *
 * Uso:
 *   npx tsx scripts/rotate-clinical-key.ts            # simulación
 *   npx tsx scripts/rotate-clinical-key.ts --apply    # escribe
 *   npx tsx scripts/rotate-clinical-key.ts --apply --batch=200
 */
import { prisma } from "@/lib/prisma";
import { clinicalKeyStatus, currentClinicalKeyId, needsReencrypt, reencryptField } from "@/server/security/fieldCrypto";
import { clinicalCryptoStatus, refreshClinicalCanary } from "@/server/security/clinicalCanary";

export type RotationTotals = { scanned: number; pending: number; rotated: number; unreadable: number; skipped: number };

type Table = {
  name: string;
  /** Lote de filas cifradas con id > cursor, ordenado por id. */
  page: (cursor: string | null, take: number) => Promise<Array<{ id: string; value: string }>>;
  /** Actualiza solo si el valor sigue igual; devuelve 1 si escribió. */
  update: (id: string, previous: string, next: string) => Promise<number>;
};

const enc = { startsWith: "enc:" };
const after = (cursor: string | null) => (cursor ? { id: { gt: cursor } } : {});

export const ROTATION_TABLES: Table[] = [
  {
    name: "Observation.valueString",
    page: async (cursor, take) =>
      (
        await prisma.observation.findMany({
          where: { valueString: enc, ...after(cursor) },
          select: { id: true, valueString: true },
          orderBy: { id: "asc" },
          take,
        })
      ).map((r) => ({ id: r.id, value: r.valueString ?? "" })),
    update: async (id, previous, next) => (await prisma.observation.updateMany({ where: { id, valueString: previous }, data: { valueString: next } })).count,
  },
  {
    name: "PatientBackground.data",
    page: async (cursor, take) =>
      (
        await prisma.patientBackground.findMany({ where: { data: enc, ...after(cursor) }, select: { id: true, data: true }, orderBy: { id: "asc" }, take })
      ).map((r) => ({ id: r.id, value: r.data })),
    update: async (id, previous, next) => (await prisma.patientBackground.updateMany({ where: { id, data: previous }, data: { data: next } })).count,
  },
  {
    name: "CrmScheduledMessage.text",
    page: async (cursor, take) =>
      (
        await prisma.crmScheduledMessage.findMany({ where: { text: enc, ...after(cursor) }, select: { id: true, text: true }, orderBy: { id: "asc" }, take })
      ).map((r) => ({ id: r.id, value: r.text })),
    update: async (id, previous, next) => (await prisma.crmScheduledMessage.updateMany({ where: { id, text: previous }, data: { text: next } })).count,
  },
  // Columnas cifradas que se agregaron después de PS09. Toda columna cifrada nueva va aquí, o quedaría ilegible al cambiar
  // la clave. Lista fija: los nombres no vienen de afuera.
  ...(
    [
      ["ClinicalRecordVersion", "diff"],
      ["ClinicalAddendum", "text"],
      ["PatientConsent", "signature"],
      ["ExamOrder", "indications"],
      ["ExamOrder", "reviewNote"],
      ["ExamResult", "values"],
      ["ExamResult", "notes"],
      ["ClinicalVisit", "signedCopy"],
      ["ClinicalVisit", "closureDraft"],
      ["ClinicalRecordValue", "value"],
      ["ImagingReading", "text"],
      ["PatientImaging", "thumbnail"],
      ["ImagingSeries", "thumbnail"],
      ["Prescription", "items"],
      ["Prescription", "notes"],
      ["AdverseEvent", "description"],
      ["AdverseEvent", "immediateActions"],
      ["AdverseEvent", "analysis"],
      ["AdverseEvent", "correctiveActions"],
      ["ImagingStudy", "dicomPatientEnc"],
      ["ImagingAnnotation", "data"],
      ["TeamChatGroupMessage", "textEnc"],
    ] as const
  ).map(([table, column]) => rawTable(table, column)),
];

/** Tabla con id texto y una columna de texto cifrada, por SQL directo (actualiza con la misma condición). */
function rawTable(table: string, column: string): Table {
  const t = `"${table}"`;
  const c = `"${column}"`;
  return {
    name: `${table}.${column}`,
    page: async (cursor, take) =>
      cursor
        ? prisma.$queryRawUnsafe<Array<{ id: string; value: string }>>(
            `select id, ${c} as value from ${t} where ${c} like 'enc:%' and id > $1 order by id asc limit $2`,
            cursor,
            take,
          )
        : prisma.$queryRawUnsafe<Array<{ id: string; value: string }>>(
            `select id, ${c} as value from ${t} where ${c} like 'enc:%' order by id asc limit $1`,
            take,
          ),
    update: async (id, previous, next) =>
      prisma.$executeRawUnsafe(`update ${t} set ${c} = $1 where id = $2 and ${c} = $3`, next, id, previous),
  };
}

export async function rotateClinicalKey(options: {
  apply: boolean;
  batch?: number;
  tables?: Table[];
  log?: (line: string) => void;
}): Promise<{ totals: RotationTotals; byTable: Record<string, RotationTotals>; unreadableIds: string[] }> {
  const log = options.log ?? (() => undefined);
  const take = Math.max(10, Math.min(options.batch ?? 200, 1000));
  const totals: RotationTotals = { scanned: 0, pending: 0, rotated: 0, unreadable: 0, skipped: 0 };
  const byTable: Record<string, RotationTotals> = {};
  const unreadableIds: string[] = [];

  for (const table of options.tables ?? ROTATION_TABLES) {
    const t: RotationTotals = { scanned: 0, pending: 0, rotated: 0, unreadable: 0, skipped: 0 };
    let cursor: string | null = null;
    for (;;) {
      const rows = await table.page(cursor, take);
      if (rows.length === 0) break;
      for (const row of rows) {
        t.scanned++;
        if (!needsReencrypt(row.value)) continue;
        t.pending++;
        let next: string;
        try {
          next = reencryptField(row.value);
        } catch {
          t.unreadable++;
          unreadableIds.push(`${table.name}#${row.id}`);
          continue;
        }
        if (!options.apply) continue;
        const written = await table.update(row.id, row.value, next);
        if (written) t.rotated++;
        else t.skipped++; // Cambió mientras tanto (alguien guardó): ya quedó con la clave actual.
      }
      cursor = rows[rows.length - 1].id;
      log(`  ${table.name}: ${t.scanned} revisados, ${t.pending} por rotar, ${t.rotated} rotados, ${t.unreadable} ilegibles`);
    }
    byTable[table.name] = t;
    for (const k of Object.keys(totals) as Array<keyof RotationTotals>) totals[k] += t[k];
  }
  return { totals, byTable, unreadableIds };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const batchArg = args.find((a) => a.startsWith("--batch="));
  const batch = batchArg ? Number(batchArg.split("=")[1]) : 200;

  const config = clinicalKeyStatus();
  if (config !== "ok") {
    console.error(
      config === "missing"
        ? "Falta CLINICAL_DATA_KEY en el entorno."
        : "CLINICAL_DATA_KEY o CLINICAL_DATA_KEY_PREVIOUS no son válidas (32 bytes en base64).",
    );
    process.exit(1);
  }
  console.log(`${apply ? "ROTACIÓN" : "SIMULACIÓN (usa --apply para escribir)"} · clave actual versión ${currentClinicalKeyId()}`);

  const before = await clinicalCryptoStatus({ force: true });
  if (before === "mismatch") {
    console.error("El registro de control no se descifra con ninguna clave configurada: revisa CLINICAL_DATA_KEY y CLINICAL_DATA_KEY_PREVIOUS antes de rotar.");
    process.exit(1);
  }

  const { totals, byTable, unreadableIds } = await rotateClinicalKey({ apply, batch, log: (l) => console.log(l) });
  console.log("\nResumen:");
  for (const [name, t] of Object.entries(byTable)) console.log(`- ${name}: ${JSON.stringify(t)}`);
  console.log(`Total: ${JSON.stringify(totals)}`);
  if (unreadableIds.length) {
    console.log(`\n${unreadableIds.length} valores no se pudieron leer con ninguna clave y NO se tocaron (ids):`);
    for (const id of unreadableIds.slice(0, 50)) console.log(`  ${id}`);
  }

  if (apply && totals.unreadable === 0) {
    await refreshClinicalCanary();
    console.log("\nRegistro de control actualizado a la clave actual. Ya se puede retirar CLINICAL_DATA_KEY_PREVIOUS.");
  } else if (apply) {
    console.log("\nQuedaron valores ilegibles: NO retires CLINICAL_DATA_KEY_PREVIOUS todavía.");
  }
  await prisma.$disconnect();
}

// Solo corre como script (las pruebas importan las funciones).
if (process.argv[1] && /rotate-clinical-key\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch(async (error) => {
    console.error("La rotación falló:", error instanceof Error ? error.message : "error desconocido");
    await prisma.$disconnect();
    process.exit(1);
  });
}
