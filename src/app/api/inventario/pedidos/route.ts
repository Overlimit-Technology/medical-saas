import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const schema = z.object({ supplierId: z.string().max(60).nullable(), channel: z.enum(["WHATSAPP", "EMAIL", "PDF"]), lines: z.array(z.object({ productId: z.string().min(1).max(60), quantity: z.number().int() })).max(300) });

/** GET /api/inventario/pedidos → qué conviene pedir y los pedidos recientes. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await MonthlyService.orders(session)) });
  } catch (error) {
    return inventoryFail(error, "No se pudo cargar el pedido.");
  }
}

/** POST /api/inventario/pedidos → deja un pedido «en camino». */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const item = await MonthlyService.createOrder(session, schema.parse(await req.json().catch(() => null)));
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo guardar el pedido.");
  }
}
