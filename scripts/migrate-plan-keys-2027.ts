/**
 * Planes 2027: pasa ClinicSubscription.planKey de las llaves antiguas a las nuevas
 * (basic → consulta, pro → plus, enterprise → total).
 *
 * - Correr SOLO cuando el código de `rediseno` esté en producción: el código antiguo de `main` no conoce las llaves
 *   nuevas. El código nuevo lee las dos (normalizePlanKey), así que no hay apuro.
 * - Por defecto es una SIMULACIÓN; para escribir: `--apply`. Idempotente: una segunda pasada no cambia nada.
 * - Cada fila se actualiza con condición (la llave no cambió mientras tanto).
 *
 * Uso:
 *   npx tsx scripts/migrate-plan-keys-2027.ts            # simulación
 *   npx tsx scripts/migrate-plan-keys-2027.ts --apply    # escribe
 */
import { prisma } from "@/lib/prisma";
import { planKeyMigrations } from "@/lib/plans/planKeyMigration";

async function main() {
  const apply = process.argv.includes("--apply");
  const rows = await prisma.clinicSubscription.findMany({ select: { id: true, clinicId: true, planKey: true } });
  const changes = planKeyMigrations(rows);
  console.log(`${rows.length} suscripciones; ${changes.length} con llave antigua.`);
  for (const c of changes) console.log(`  ${c.clinicId}: ${c.from} → ${c.to}`);
  if (!apply) {
    console.log("Simulación: no se escribió nada. Usa --apply para escribir.");
    return;
  }
  let done = 0;
  for (const c of changes) {
    const r = await prisma.clinicSubscription.updateMany({ where: { id: c.id, planKey: c.from }, data: { planKey: c.to } });
    done += r.count;
  }
  console.log(`Listo: ${done} actualizadas.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
