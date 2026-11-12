import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { getReportes, type Periodo } from "@/server/reportes/ReportesService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/reportes?periodo=semana|mes|trimestre -> indicadores de la sede contra el período anterior. Solo Administrador. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (session.role !== "ADMIN" && session.isSuperAdmin !== true) throw new Error("Acceso denegado.");
    const p = new URL(req.url).searchParams.get("periodo");
    const periodo: Periodo = p === "semana" || p === "trimestre" ? p : "mes";
    const data = await getReportes(session.clinicId, periodo);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los reportes.");
  }
}
