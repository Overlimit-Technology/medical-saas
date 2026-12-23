import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const schema = z.object({ items: z.array(z.object({ name: z.string().min(1).max(100), unit: z.string().max(20), minStock: z.number().int().min(0).max(100_000), tracking: z.enum(["DAILY", "CONTROLLED"]).optional() })).min(1, "Marca al menos un insumo.").max(100) });

/** POST /api/inventario/iniciar → crea los insumos marcados de la lista para partir. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const { items } = schema.parse(await req.json().catch(() => null));
    return NextResponse.json({ ok: true, ...(await MonthlyService.start(session, items)) }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo crear la lista.");
  }
}
