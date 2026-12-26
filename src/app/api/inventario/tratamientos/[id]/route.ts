import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

const schema = z.object({ supplies: z.array(z.object({ productId: z.string().min(1).max(60), quantity: z.number().int() })).max(40) });

/** F-020 · PUT {supplies} → reemplaza los insumos por sesión de un tratamiento. */
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const d = schema.parse(await req.json().catch(() => null));
    return NextResponse.json(await InventoryService.setTreatmentSupplies(session, params.id, d.supplies));
  } catch (error) {
    return inventoryFail(error, "No se pudieron guardar los insumos.");
  }
}
