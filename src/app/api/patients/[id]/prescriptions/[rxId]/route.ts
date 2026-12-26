import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { logRxAccess, rxFail, rxSession } from "@/server/prescriptions/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** F-006 · DELETE {reason}: anula la receta (no se borra: queda en el historial como anulada). */
export async function DELETE(req: Request, props: { params: Promise<{ id: string; rxId: string }> }) {
  const params = await props.params;
  try {
    const session = await rxSession({ patientId: params.id });
    const body = z.object({ reason: z.string().max(1000) }).safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Escribe por qué se anula." }, { status: 400 });
    const own = await prisma.prescription.findFirst({ where: { id: params.rxId, patientId: params.id, clinicId: session.clinicId }, select: { id: true } });
    if (!own) return NextResponse.json({ ok: false, error: "Receta no encontrada." }, { status: 404 });
    await PrescriptionsService.void(session, params.rxId, body.data.reason);
    await logRxAccess(session, params.id, "EDIT", params.rxId, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return rxFail(error, "No se pudo anular la receta.");
  }
}
