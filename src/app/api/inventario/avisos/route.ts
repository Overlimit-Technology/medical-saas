import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { assertManage } from "@/server/inventory/InventoryService";
import { dismissNotice, reportLow, reportable } from "@/server/inventory/notices";
import { syncTaskRules } from "@/server/tareas/rules";

export const dynamic = "force-dynamic";

const schema = z.object({ productId: z.string().min(1).max(60) });
const refresh = (clinicId: string) => syncTaskRules(clinicId, { force: true, only: ["STOCK_BAJO"] }).catch(() => undefined);

/** GET /api/inventario/avisos → nombres de los insumos, para que cualquiera avise. Sin permiso de inventario. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await reportable(session) });
  } catch (error) {
    return inventoryFail(error, "No se pudo cargar la lista.");
  }
}

/** POST /api/inventario/avisos {productId} → «Se está acabando». */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const { productId } = schema.parse(await req.json().catch(() => null));
    const result = await reportLow(session, productId);
    await refresh(session.clinicId);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return inventoryFail(error, "No se pudo avisar.");
  }
}

/** DELETE /api/inventario/avisos {productId} → «Todavía queda»: cierra lo que avisó una persona. */
export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    assertManage(session);
    const { productId } = schema.parse(await req.json().catch(() => null));
    await dismissNotice(session, productId);
    await refresh(session.clinicId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inventoryFail(error, "No se pudo cerrar el aviso.");
  }
}
