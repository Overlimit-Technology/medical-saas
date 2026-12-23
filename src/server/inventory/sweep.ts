import { prisma } from "@/lib/prisma";
import { hasFeature } from "@/lib/plans/entitlements";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { syncTaskRules } from "@/server/tareas/rules";

/** Una vez al día: avisos de insumos y conteo del mes en cada sede que usa Inventario, aunque nadie abra Tareas. */
export async function sweepSupplies() {
  const rows = await prisma.inventoryProduct.groupBy({ by: ["clinicId"], where: { archived: false } });
  let processed = 0;
  let failed = 0;
  for (const { clinicId } of rows) {
    try {
      if (!hasFeature(await getEntitlements(clinicId), "inventory")) continue;
      await syncTaskRules(clinicId, { force: true, only: ["STOCK_BAJO", "CONTEO_INSUMOS"] });
      processed += 1;
    } catch (error) {
      failed += 1;
      console.error("[insumos] no se pudo revisar una sede", error instanceof Error ? error.message : error);
    }
  }
  return { processed, failed };
}
