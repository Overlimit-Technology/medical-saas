import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { getSucursales } from "@/server/sucursales/SucursalesService";
import type { Periodo } from "@/server/reportes/ReportesService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/sucursales?periodo=semana|mes|trimestre -> comparación de las sedes del Administrador. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const p = new URL(req.url).searchParams.get("periodo");
    const periodo: Periodo = p === "semana" || p === "trimestre" ? p : "mes";
    return NextResponse.json({ ok: true, data: await getSucursales(session.userId, session.clinicId, periodo) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las sucursales.");
  }
}
