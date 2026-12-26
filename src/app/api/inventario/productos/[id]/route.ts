import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";
import { productSchema } from "../schema";

export const dynamic = "force-dynamic";

/** F-020 · PATCH → edita nombre, código, categoría, unidad y stock mínimo. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const item = await InventoryService.saveProduct(session, params.id, productSchema.parse(await req.json().catch(() => null)));
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return inventoryFail(error, "No se pudo guardar el producto.");
  }
}

/** F-020 · DELETE → archiva el producto (su historial se conserva). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    return NextResponse.json(await InventoryService.archiveProduct(session, params.id));
  } catch (error) {
    return inventoryFail(error, "No se pudo archivar el producto.");
  }
}
