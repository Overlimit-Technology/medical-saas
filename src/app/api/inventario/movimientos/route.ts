import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { InventoryService } from "@/server/inventory/InventoryService";
import { inventoryFail } from "@/server/inventory/http";

export const dynamic = "force-dynamic";

/** F-020 · GET /api/inventario/movimientos?producto=<id> → historial (los 100 más recientes). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const productId = new URL(req.url).searchParams.get("producto") ?? undefined;
    return NextResponse.json({ ok: true, items: await InventoryService.movements(session, { productId: productId?.slice(0, 60) }) });
  } catch (error) {
    return inventoryFail(error, "No se pudo cargar el historial.");
  }
}

const id = z.string().min(1).max(60);
const qty = z.number().int();
const note = z.string().max(400).optional();
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("IN"), productId: id, warehouseId: id, quantity: qty, unitCost: z.number().int().nullable().optional(), lotCode: z.string().max(80).optional(), expiresAt: z.string().max(10).nullable().optional(), note }),
  z.object({ kind: z.literal("OUT"), productId: id, warehouseId: id, quantity: qty, lotCode: z.string().max(80).nullable().optional(), note }),
  z.object({ kind: z.literal("ADJUST"), productId: id, warehouseId: id, counted: qty, lotCode: z.string().max(80).optional(), note }),
  z.object({ kind: z.literal("TRANSFER"), productId: id, warehouseId: id, toWarehouseId: id, quantity: qty, note }),
  z.object({ kind: z.literal("TREATMENT"), treatmentId: id, warehouseId: id, sessions: z.number().int().optional(), patientId: id.nullable().optional(), note }),
]);

/** F-020 · POST /api/inventario/movimientos → entrada, salida, ajuste, traslado o descontar los insumos de un tratamiento. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const d = schema.parse(await req.json().catch(() => null));
    const result = d.kind === "TREATMENT" ? await InventoryService.consumeTreatment(session, d) : await InventoryService.move(session, d);
    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo registrar el movimiento.");
  }
}
