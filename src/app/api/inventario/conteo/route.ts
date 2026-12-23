import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const schema = z.union([z.object({ finish: z.literal(true) }), z.object({ productId: z.string().min(1).max(60), warehouseId: z.string().min(1).max(60), counted: z.number().int() })]);

/** GET /api/inventario/conteo → lo que hay que contar este mes y lo ya contado. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await MonthlyService.count(session)) });
  } catch (error) {
    return inventoryFail(error, "No se pudo cargar el conteo.");
  }
}

/** POST /api/inventario/conteo {productId, warehouseId, counted} guarda uno; {finish: true} termina el mes. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const d = schema.parse(await req.json().catch(() => null));
    const result = "finish" in d ? await MonthlyService.finishCount(session) : await MonthlyService.saveCount(session, d);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return inventoryFail(error, "No se pudo guardar el conteo.");
  }
}
