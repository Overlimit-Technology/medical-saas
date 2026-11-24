import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { syncChargesSafe } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";
import { getResumen } from "@/server/super-admin/gestion/resumen";

export const dynamic = "force-dynamic";

// Resumen de la gestion: KPI reales, alertas y lista de "requiere accion". Sincroniza los cobros antes de leer.
export async function GET() {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const now = new Date();
    await syncChargesSafe(now);
    return NextResponse.json({ ok: true, ...(await getResumen(now)) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar el resumen.", "gestion/resumen GET");
  }
}
