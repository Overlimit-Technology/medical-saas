import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

/** F-020 · GET /api/inventario → bodegas, productos con su stock, topes del plan y permisos. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await InventoryService.overview(session)) });
  } catch (error) {
    return inventoryFail(error, "No se pudo cargar el inventario.");
  }
}
