// Deja SOLO 4 cuentas para entrar a una base de PRUEBA, todas con la misma clave simple:
//   admin@medigest.cl        Administrador (sedes Centro y Norte)
//   secretaria@medigest.cl   Secretaria (Centro)
//   profesional@medigest.cl  Profesional (Centro, con su agenda y atenciones)
//   contador@medigest.cl     Contador (Centro, perfil "Contador")
// Clave de todas: test123
//
// Las demás cuentas NO se borran (son dueñas de citas, fichas y pagos de prueba): quedan sin
// poder entrar (clave aleatoria). Los otros profesionales siguen apareciendo en la agenda.
// OJO: los tests automáticos (npm run test:*) usan las cuentas originales. Para volver a ellas,
// crea la base de nuevo y carga los datos de prueba otra vez. Es solo para mirar la app.
//
// Uso (después de cargar los datos de prueba):
//   node scripts/cuentas-simples.mjs
import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";
import bcrypt from "bcryptjs";

dotenv.config({ path: path.resolve(".env.local") });
dotenv.config();

const url = process.env.DATABASE_URL ?? process.env.DIRECT_URL;
if (!url) {
  console.error("Falta DATABASE_URL en el archivo .env.");
  process.exit(1);
}

const PASSWORD = "test123";
const ACCOUNTS = [
  { id: "seed_env_admin_sede", email: "admin@medigest.cl", label: "Administrador" },
  { id: "seed_cm_usr_sec_centro", email: "secretaria@medigest.cl", label: "Secretaria" },
  { id: "seed_cm_usr_doc_general", email: "profesional@medigest.cl", label: "Profesional" },
  { id: "seed_env_contador", email: "contador@medigest.cl", label: "Contador" },
];
const CENTRO = "seed_cm_clinic_centro";

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  // Seguridad: solo en una base con los datos de prueba cargados.
  const ids = ACCOUNTS.map((a) => a.id);
  const found = await client.query('SELECT id FROM "User" WHERE id = ANY($1)', [ids]);
  if (found.rowCount !== ACCOUNTS.length) {
    console.error("No encontré las cuentas de prueba. Primero corre: node scripts/seed-test-data.mjs --force");
    process.exit(1);
  }

  await client.query("BEGIN");
  const hash = await bcrypt.hash(PASSWORD, 10);

  // 1) Las demás cuentas quedan sin poder entrar (clave aleatoria). No se borran.
  const locked = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10);
  const others = await client.query('UPDATE "User" SET "passwordHash" = $1 WHERE NOT (id = ANY($2))', [locked, ids]);

  // 2) Liberar los correos simples si otra cuenta ya los usa.
  const emails = ACCOUNTS.map((a) => a.email);
  await client.query(
    `UPDATE "User" SET email = 'antiguo.' || id || '@medigest.test' WHERE email = ANY($1) AND NOT (id = ANY($2))`,
    [emails, ids],
  );

  // 3) Las 4 cuentas: correo simple, clave test123, activas y sin cambio de clave obligatorio.
  for (const a of ACCOUNTS) {
    await client.query(
      `UPDATE "User" SET email = $1, "passwordHash" = $2, status = 'ACTIVE', "mustChangePassword" = false WHERE id = $3`,
      [a.email, hash, a.id],
    );
  }

  // 4) Perfil "Contador" en Centro (Inicio de Finanzas y el menú dice "Contador").
  const perms = ["CAJA", "REPORTES", "LIQUIDACIONES", "TAREAS", "CHAT"];
  const prof = await client.query(
    `INSERT INTO "AccessProfile" (id, "clinicId", name, description, "baseRole", permissions, "homeVariant", template, "updatedAt")
     VALUES ($1, $2, 'Contador', 'Caja, reportes y liquidaciones. Sin fichas clínicas.', 'SECRETARY', $3, 'finanzas', 'CONTADOR', now())
     ON CONFLICT ("clinicId", name) DO UPDATE SET permissions = EXCLUDED.permissions, "homeVariant" = 'finanzas', "updatedAt" = now()
     RETURNING id`,
    ["seed_profile_contador", CENTRO, perms],
  );
  await client.query(`UPDATE "User" SET "accessProfileId" = $1, role = 'SECRETARY', permissions = $2 WHERE id = 'seed_env_contador'`, [
    prof.rows[0].id,
    perms,
  ]);

  await client.query("COMMIT");
  console.log(`Listo. ${others.rowCount} cuentas más quedaron sin acceso (no se borraron).`);
  console.log("Entra con cualquiera de estas, clave test123, sede MediGest Centro:");
  for (const a of ACCOUNTS) console.log(`  ${a.label.padEnd(14)} ${a.email}`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error("No se pudo cambiar las cuentas:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
