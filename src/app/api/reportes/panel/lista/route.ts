import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { LIST_KINDS, getList, type ListKind } from "@/server/reportes/PanelService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";
const SHOWN = 300;

/** GET /api/reportes/panel/lista?que=income&…filtros → las filas que componen una cifra (las 300 más recientes y el total). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "REPORTES");
    await requireFeature(session.clinicId, "reports");
    const q = new URL(req.url).searchParams;
    const kind = q.get("que") as ListKind;
    if (!LIST_KINDS.includes(kind)) return NextResponse.json({ ok: false, error: "No conocemos esa lista." }, { status: 400 });
    const list = await getList(session, kind, (k) => q.get(k));
    return NextResponse.json({ ok: true, ...list, rows: list.rows.slice(0, SHOWN) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error, "No se pudo cargar el detalle.");
  }
}
