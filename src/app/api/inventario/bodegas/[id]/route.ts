import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

/** F-020 · DELETE → archiva la bodega si está vacía. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    return NextResponse.json(await InventoryService.archiveWarehouse(session, params.id));
  } catch (error) {
    return inventoryFail(error, "No se pudo archivar la bodega.");
  }
}
