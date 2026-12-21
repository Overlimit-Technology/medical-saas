/**
 * 4.1 · Carga el vademécum desde el archivo público del registro sanitario del ISP.
 *
 * De dónde sale el archivo: el ISP publica los productos farmacéuticos registrados (registro sanitario,
 * nombre, titular, principio activo, forma farmacéutica, condición de venta y estado). Descárgalo en CSV o
 * Excel (.xlsx) desde el sitio del ISP o desde datos.gob.cl y anota la fecha del archivo.
 *
 * - Repetible: la llave es el n.º de registro. Lo nuevo se crea, lo que cambió se actualiza y lo que ya no
 *   viene en el archivo completo queda «no vigente» (no se borra: puede estar en recetas antiguas).
 * - Por defecto es una SIMULACIÓN; para escribir: `--apply`.
 * - `--parcial`: el archivo trae solo una parte del registro (no se marca nada como no vigente).
 *
 * Uso:
 *   npx tsx scripts/import-vademecum.ts ruta/al/archivo.csv --fecha=2026-12-15            # simulación
 *   npx tsx scripts/import-vademecum.ts ruta/al/archivo.xlsx --fecha=2026-12-15 --apply   # escribe
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { prisma } from "@/lib/prisma";
import { readStatementFile } from "@/lib/reconciliation/statement";
import { findCatalogHeader, planCatalogImport, searchTextOf, toMedicationRows, type MedicationRow, type SaleCondition } from "@/lib/prescriptions/ispCatalog";

const BATCH = 500;

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Falta la ruta del archivo del ISP (CSV o .xlsx).");
  const apply = process.argv.includes("--apply");
  const partial = process.argv.includes("--parcial");
  const dateArg = process.argv.find((a) => a.startsWith("--fecha="))?.slice(8) ?? null;
  if (dateArg && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) throw new Error("--fecha debe ser AAAA-MM-DD.");

  const table = readStatementFile(new Uint8Array(readFileSync(file)));
  const h = findCatalogHeader(table);
  if (h < 0) throw new Error("No encontré las columnas de registro, nombre y principio activo en el archivo.");
  const parsed = toMedicationRows(table[h], table.slice(h + 1));
  console.log(`${parsed.rows.length} productos leídos (${parsed.skipped} filas sin registro o nombre).`);

  const existing = await prisma.medication.findMany({ select: { ispRegistry: true, brandName: true, activeIngredient: true, form: true, strength: true, saleCondition: true, holder: true, active: true } });
  const plan = planCatalogImport(
    existing.map((e) => ({ ...e, saleCondition: e.saleCondition as SaleCondition })),
    parsed.rows,
    { fullFile: !partial },
  );
  console.log(`Nuevos: ${plan.create.length} · cambiados: ${plan.update.length} · iguales: ${plan.unchanged} · pasan a no vigentes: ${plan.deactivate.length}.`);
  if (!apply) {
    console.log("Simulación: no se escribió nada. Usa --apply para escribir.");
    return;
  }
  const data = (m: MedicationRow) => ({ ...m, searchText: searchTextOf(m) });
  for (let i = 0; i < plan.create.length; i += BATCH) {
    await prisma.medication.createMany({ data: plan.create.slice(i, i + BATCH).map(data), skipDuplicates: true });
  }
  for (const m of plan.update) await prisma.medication.update({ where: { ispRegistry: m.ispRegistry }, data: data(m) });
  for (let i = 0; i < plan.deactivate.length; i += BATCH) {
    await prisma.medication.updateMany({ where: { ispRegistry: { in: plan.deactivate.slice(i, i + BATCH) } }, data: { active: false } });
  }
  await prisma.medicationCatalogImport.create({
    data: {
      source: basename(file).slice(0, 200),
      sourceDate: dateArg ? new Date(`${dateArg}T12:00:00Z`) : null,
      rows: parsed.rows.length,
      created: plan.create.length,
      updated: plan.update.length,
      deactivated: plan.deactivate.length,
    },
  });
  console.log("Listo.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
