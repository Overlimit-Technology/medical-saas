import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { getClientActivity } from "@/server/super-admin/gestion/clientsQuery";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";
import { intParam } from "@/server/super-admin/gestion/params";

export const dynamic = "force-dynamic";

// Pestana Actividad: registro de gestion + historial legado + ultimos accesos. ?cursor=ISO&limit=30
export async function GET(req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const sp = new URL(req.url).searchParams;
    const result = await getClientActivity(context.params.clinicId, {
      cursor: sp.get("cursor"),
      limit: intParam(sp.get("limit"), 30, 1, 100),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar la actividad.", "clinics/[id]/activity GET");
  }
}
