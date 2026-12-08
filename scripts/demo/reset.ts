/**
 * Borra todo lo de la demo y nada más: filas de las clínicas `demo_clinic_*`, las cuentas `demo_u_*` y los archivos
 * de esas clínicas en Cloudinary. Las demás clínicas y cuentas no se tocan.
 */
import { prisma } from "@/lib/prisma";
import { DEMO_CLINIC_IDS, DEMO_USER_IDS } from "./config";
import { log } from "./lib";

async function tablesWith(column: string) {
  const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
    WHERE c.table_schema = 'public' AND c.column_name = ${column} AND t.table_type = 'BASE TABLE'`;
  return rows.map((r) => r.table_name);
}

export async function resetDemo() {
  log("Reset", "borrando datos de la demo");
  const clinicTables = (await tablesWith("clinicId")).filter((t) => t !== "Clinic");
  let pending = [...clinicTables];
  for (let pass = 1; pending.length && pass <= 12; pass++) {
    const failed: string[] = [];
    for (const table of pending) {
      try {
        await prisma.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "clinicId" = ANY($1::text[])`, DEMO_CLINIC_IDS);
      } catch {
        failed.push(table);
      }
    }
    pending = failed;
  }
  if (pending.length) throw new Error(`No pude borrar la demo de: ${pending.join(", ")}`);
  await prisma.$executeRawUnsafe(`DELETE FROM "Clinic" WHERE id = ANY($1::text[])`, DEMO_CLINIC_IDS);

  // Filas de las cuentas demo que no tienen clínica (bitácora, sesiones…): las que apuntan a las cuentas se borran en cascada.
  const auditTables = await tablesWith("userId");
  for (const table of auditTables) {
    if (table === "User") continue;
    await prisma.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "userId" = ANY($1::text[])`, DEMO_USER_IDS).catch(() => null);
  }
  await prisma.$executeRawUnsafe(`DELETE FROM "User" WHERE id = ANY($1::text[])`, DEMO_USER_IDS);
  await deleteCloudinaryAssets();
  log("Reset", "listo");
}

async function deleteCloudinaryAssets() {
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    log("Reset", "sin credenciales de Cloudinary: no se borran archivos");
    return;
  }
  const { v2: cloudinary } = await import("cloudinary");
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  let removed = 0;
  for (const clinicId of DEMO_CLINIC_IDS) {
    for (const resource_type of ["image", "raw"] as const) {
      for (const type of ["authenticated", "upload", "private"] as const) {
        for (let i = 0; i < 20; i++) {
          const res = await cloudinary.api
            .delete_resources_by_prefix(`clinics/${clinicId}/`, { resource_type, type })
            .catch(() => null);
          const n = res ? Object.keys(res.deleted ?? {}).length : 0;
          removed += n;
          if (!res?.partial) break;
        }
      }
    }
  }
  log("Reset", `${removed} archivos borrados de Cloudinary`);
}
