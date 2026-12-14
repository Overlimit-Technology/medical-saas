import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

/** F-020 · POST /api/inventario/bodegas {name} → crea una bodega (respeta el tope del plan). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const d = z.object({ name: z.string().max(120) }).parse(await req.json().catch(() => null));
    return NextResponse.json({ ok: true, item: await InventoryService.createWarehouse(session, d) }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo crear la bodega.");
  }
}
