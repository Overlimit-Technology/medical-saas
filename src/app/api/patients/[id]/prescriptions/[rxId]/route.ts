import { NextResponse } from "next/server";
import { z } from "zod";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { logRxAccess, rxFail, rxSession } from "@/server/prescriptions/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** F-006 · DELETE {reason}: anula la receta (no se borra: queda en el historial como anulada). */
export async function DELETE(req: Request, { params }: { params: { id: string; rxId: string } }) {
  try {
    const session = await rxSession();
    const body = z.object({ reason: z.string().max(1000) }).safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Escribe por qué se anula." }, { status: 400 });
    await PrescriptionsService.void(session, params.rxId, body.data.reason);
    await logRxAccess(session, params.id, "EDIT", params.rxId, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return rxFail(error, "No se pudo anular la receta.");
  }
}
