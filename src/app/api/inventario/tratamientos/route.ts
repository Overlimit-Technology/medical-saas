import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

/** F-020 · GET → tratamientos de la sede con los insumos que usa cada uno por sesión. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await InventoryService.treatmentSupplies(session) });
  } catch (error) {
    return inventoryFail(error, "No se pudieron cargar los tratamientos.");
  }
}
