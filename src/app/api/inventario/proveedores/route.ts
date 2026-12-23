import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().min(1, "Escribe el nombre del proveedor.").max(120), phone: z.string().max(40).nullable().optional(), email: z.union([z.string().email("Revisa el correo.").max(160), z.literal("")]).nullable().optional() });

/** POST /api/inventario/proveedores → agrega un proveedor (los mismos de Caja › Gastos). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, item: await MonthlyService.addSupplier(session, schema.parse(await req.json().catch(() => null))) }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo agregar el proveedor.");
  }
}
