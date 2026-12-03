import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { canUseCaja } from "@/lib/navigation";
import { CajaService } from "@/server/caja/CajaService";
import { apiError } from "@/server/http/apiError";

const schema = z.object({ notes: z.string().trim().max(250).optional().nullable() });

/** POST /api/caja/cierre -> cierra (o vuelve a cerrar) la caja de hoy y guarda los totales. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    await CajaService.close({ clinicId: session.clinicId, userId: session.userId, notes: parsed.data.notes ?? null });
    const data = await CajaService.getDay(session.clinicId);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudo cerrar la caja.");
  }
}
