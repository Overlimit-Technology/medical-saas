import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canUseCaja } from "@/lib/navigation";
import { CajaService } from "@/server/caja/CajaService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/caja/dia[?fecha=AAAA-MM-DD] -> caja de hoy (o de un día pasado): totales, por medio de pago, pendientes, movimientos y cierre. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    const fecha = new URL(req.url).searchParams.get("fecha");
    const data = await CajaService.getDay(session.clinicId, new Date(), fecha);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudo cargar la caja.");
  }
}
