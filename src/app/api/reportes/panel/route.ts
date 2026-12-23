import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { getPanel } from "@/server/reportes/PanelService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/reportes/panel?from&to&doctor&treatment&branch&agreement&channel&weekday → cifras, gráficos y qué mirar hoy. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "REPORTES");
    await requireFeature(session.clinicId, "reports");
    const q = new URL(req.url).searchParams;
    return NextResponse.json({ ok: true, data: await getPanel(session, (k) => q.get(k)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los reportes.");
  }
}
