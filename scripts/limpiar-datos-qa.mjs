// Borra de la base LOCAL los datos que dejan las pruebas de API y las revisiones manuales (QA), para que el panel
// de gestion muestre solo los datos de ejemplo del seed.
//
// Uso:
//   npm run qa:limpiar            muestra lo que borraria (no cambia nada)
//   npm run qa:limpiar -- --si    borra
//
// Se borra, por nombre:
//   - Sedes "Test Dashboard ...", "QA ..." y "QA-GESTION-..." (con sus usuarios propios; el resto cae en cascada).
//   - Planes "QA ..." y "QA-GESTION-..." (las sedes que los usen quedan sin plan).
//   - Usuarios "test.dashboard.*@medigest.test" y "qa.*@medigest.test" sin sede.
// Nunca toca los datos del seed (ids "seed_*") ni corre contra una base que no sea local.
import "dotenv/config";
import pg from "pg";

const apply = process.argv.includes("--si");
const url = process.env.DATABASE_URL ?? process.env.DIRECT_URL;
if (!url) {
  console.error("Falta DATABASE_URL en el entorno (.env).");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) {
  console.error(`Solo se limpia una base local (DATABASE_URL apunta a "${host}").`);
  process.exit(1);
}

const CLINIC_WHERE = `id NOT LIKE 'seed\\_%' AND (name LIKE 'Test Dashboard %' OR name LIKE 'QA %' OR name LIKE 'QA-GESTION-%')`;
const PLAN_WHERE = `id NOT LIKE 'seed\\_%' AND (name LIKE 'QA %' OR name LIKE 'QA-GESTION-%')`;
const QA_EMAIL = `(u.email LIKE 'test.dashboard.%@medigest.test' OR u.email LIKE 'qa.%@medigest.test' OR u.email LIKE 'qa-gestion-%@medigest.test')`;

const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  const clinics = (await db.query(`SELECT id, name FROM "Clinic" WHERE ${CLINIC_WHERE} ORDER BY name`)).rows;
  const plans = (await db.query(`SELECT id, name FROM "Plan" WHERE ${PLAN_WHERE} ORDER BY name`)).rows;
  const ids = clinics.map((c) => c.id);
  // Usuarios cuyas sedes son todas de QA, mas los de correo de prueba que quedaron sin sede.
  const users = (
    await db.query(
      `SELECT u.id, u.email FROM "User" u
        WHERE u."isSuperAdmin" = false AND u.id NOT LIKE 'seed\\_%'
          AND (
            (EXISTS (SELECT 1 FROM "ClinicMembership" m WHERE m."userId" = u.id AND m."clinicId" = ANY($1))
             AND NOT EXISTS (SELECT 1 FROM "ClinicMembership" m WHERE m."userId" = u.id AND NOT (m."clinicId" = ANY($1))))
            OR (${QA_EMAIL}
                AND NOT EXISTS (SELECT 1 FROM "ClinicMembership" m WHERE m."userId" = u.id AND NOT (m."clinicId" = ANY($1))))
          )
        ORDER BY u.email`,
      [ids]
    )
  ).rows;

  console.log(`Sedes (${clinics.length}):`, clinics.map((c) => c.name).join(", ") || "ninguna");
  console.log(`Planes (${plans.length}):`, plans.map((p) => p.name).join(", ") || "ninguno");
  console.log(`Usuarios (${users.length}):`, users.map((u) => u.email).join(", ") || "ninguno");
  if (!apply) {
    console.log("\nNo se borro nada. Ejecuta con --si para borrar.");
  } else {
    await db.query("BEGIN");
    await db.query(`DELETE FROM "SuperAdminAuditLog" WHERE "clinicId" = ANY($1)`, [ids]);
    await db.query(`DELETE FROM "AiUsageLog" WHERE "clinicId" = ANY($1)`, [ids]);
    await db.query(`DELETE FROM "User" WHERE id = ANY($1)`, [users.map((u) => u.id)]);
    await db.query(`DELETE FROM "Clinic" WHERE id = ANY($1)`, [ids]);
    await db.query(`DELETE FROM "SuperAdminAuditLog" WHERE action LIKE 'PLAN_%' AND (summary LIKE '%QA %' OR summary LIKE '%QA-GESTION-%')`);
    await db.query(`DELETE FROM "Plan" WHERE ${PLAN_WHERE}`);
    await db.query("COMMIT");
    console.log("\nListo: datos de QA borrados de la base local.");
  }
} catch (err) {
  await db.query("ROLLBACK").catch(() => undefined);
  throw err;
} finally {
  await db.end();
}
