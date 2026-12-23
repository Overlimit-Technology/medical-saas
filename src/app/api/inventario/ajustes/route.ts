import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { inventoryFail } from "@/server/inventory/http";
import { MonthlyService } from "@/server/inventory/MonthlyService";

export const dynamic = "force-dynamic";

const schema = z.object({ ownerId: z.string().max(60).nullable(), day: z.number().int() });

/** GET /api/inventario/ajustes → quién se encarga y qué día se cuenta. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await MonthlyService.settings(session)) });
  } catch (error) {
    return inventoryFail(error, "No se pudieron cargar los ajustes.");
  }
}

/** PUT /api/inventario/ajustes {ownerId, day} → solo Administración. */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    return NextResponse.json(await MonthlyService.saveSettings(session, schema.parse(await req.json().catch(() => null))));
  } catch (error) {
    return inventoryFail(error, "No se pudo guardar.");
  }
}
