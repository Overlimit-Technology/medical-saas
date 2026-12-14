import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";
import { productSchema } from "./schema";

export const dynamic = "force-dynamic";

/** F-020 · POST /api/inventario/productos → crea un producto (respeta el tope del plan). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const item = await InventoryService.saveProduct(session, null, productSchema.parse(await req.json().catch(() => null)));
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo crear el producto.");
  }
}
