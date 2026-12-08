/**
 * Datos de demostración de Zensya (ver docs/DEMO-CUENTAS.md).
 *
 *   DEMO_TARGET=dev|prod MAIL_DRY_RUN=1 npx tsx scripts/demo/seed-demo.ts [--reset-only] [--until=<paso>]
 *
 * Siempre borra primero la demo anterior (solo lo de `demo_clinic_*` y `demo_u_*`) y la vuelve a crear con las fechas
 * corridas a hoy. Resguardos: la base tiene que ser la del destino pedido, el correo en modo simulación y sin clave de
 * Resend ni de IA, para que nada salga hacia personas reales.
 */
import "./setup";
import { prisma } from "@/lib/prisma";
import { log } from "./lib";

const HOSTS = { prod: "ep-damp-wave-ai2eiplt.", dev: "ep-shy-term-aitiap6n." } as const;
const STEPS = ["base", "agenda", "ficha", "finanzas", "documentos", "crm"] as const;
type Step = (typeof STEPS)[number];

function guard() {
  const target = process.env.DEMO_TARGET as keyof typeof HOSTS | undefined;
  if (!target || !(target in HOSTS)) throw new Error("Falta DEMO_TARGET=dev o DEMO_TARGET=prod.");
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes(HOSTS[target])) throw new Error(`DATABASE_URL no apunta a la base «${target}».`);
  if (process.env.MAIL_DRY_RUN !== "1") throw new Error("Corre con MAIL_DRY_RUN=1.");
  for (const key of ["RESEND_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "WHATSAPP_TOKEN"]) {
    if (process.env[key]) throw new Error(`${key} tiene que estar vacía: la demo no envía nada ni llama a la IA.`);
  }
  if ((globalThis as { prisma?: unknown }).prisma !== prisma) throw new Error("El cliente de base de datos del script no quedó activo (¿NODE_ENV=production?).");
  if (!process.env.CLINICAL_DATA_KEY) throw new Error("Falta CLINICAL_DATA_KEY (la ficha clínica se guarda cifrada).");
  if (target === "prod" && process.env.APP_PUBLIC_URL !== "https://app.zensya.cl") throw new Error("APP_PUBLIC_URL debe ser https://app.zensya.cl.");
  return target;
}

/**
 * En producción la clave local tiene que ser la misma que usa Vercel. Si el registro de control no existe,
 * el script lo crearía con la clave local y, si no coincide, bloquearía las fichas reales: se exige que
 * producción lo haya creado antes (abrir Super-admin › Sistema) y que la clave local lo lea.
 */
async function assertSameClinicalKey(target: string) {
  if (target !== "prod") return;
  const { decryptFieldDetailed } = await import("@/server/security/fieldCrypto");
  const rows = await prisma.cryptoCanary.findMany();
  if (rows.length === 0) throw new Error("Producción aún no crea el registro de control del cifrado: abre Super-admin › Sistema una vez y vuelve a correr.");
  for (const row of rows) {
    let ok = false;
    try { ok = decryptFieldDetailed(row.ciphertext).current; } catch { ok = false; }
    if (!ok) throw new Error("La CLINICAL_DATA_KEY local no es la que usa producción: no se carga nada.");
  }
}

async function main() {
  const target = guard();
  await assertSameClinicalKey(target);
  const until = (process.argv.find((a) => a.startsWith("--until="))?.split("=")[1] ?? "crm") as Step;
  const upto = STEPS.indexOf(until);
  if (upto < 0) throw new Error(`Paso desconocido: ${until}`);
  log("Demo", `destino ${target}, hasta «${until}»`);

  const { resetDemo } = await import("./reset");
  await resetDemo();
  if (process.argv.includes("--reset-only")) return;

  const started = Date.now();
  const { seedBase } = await import("./base");
  const ctx = await seedBase();
  if (upto < 1) return;

  const { seedPatients, seedAgenda } = await import("./agenda");
  const patients = await seedPatients();
  const appts = await seedAgenda(ctx, patients);
  if (upto < 2) return;

  const { seedClinical } = await import("./clinical");
  await seedClinical(appts, patients);
  if (upto < 3) return;

  const { seedFinance } = await import("./finance");
  await seedFinance(ctx, patients, appts);
  if (upto < 4) return;

  const { seedDocuments } = await import("./documents");
  await seedDocuments(ctx, patients, appts);
  if (upto < 5) return;

  const { seedCrm } = await import("./crm");
  await seedCrm(ctx, patients, appts);

  log("Demo", `listo en ${Math.round((Date.now() - started) / 1000)} s`);
}

main()
  .catch((e) => {
    console.error("[demo] falló:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
