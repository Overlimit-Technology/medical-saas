import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const line = z.object({ id: z.string().min(1).max(60), received: z.number().int(), unitCost: z.number().int().nullable().optional(), lotCode: z.string().max(80).optional(), expiresAt: z.string().max(10).nullable().optional() });
const schema = z.object({ warehouseId: z.string().min(1).max(60), expense: z.boolean(), lines: z.array(line).max(300) });

/** POST /api/inventario/pedidos/[id] → llegó el pedido: suma stock y deja el gasto por pagar. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const result = await MonthlyService.receiveOrder(session, params.id, schema.parse(await req.json().catch(() => null)));
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return inventoryFail(error, "No se pudo recibir el pedido.");
  }
}

/** DELETE /api/inventario/pedidos/[id] → anula un pedido que todavía no llega. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    return NextResponse.json(await MonthlyService.cancelOrder(session, params.id));
  } catch (error) {
    return inventoryFail(error, "No se pudo anular el pedido.");
  }
}
