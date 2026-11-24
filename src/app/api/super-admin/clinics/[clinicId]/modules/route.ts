import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { getClientModules } from "@/server/super-admin/gestion/clientsQuery";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

// Pestana Modulos (solo lectura en v1): derivados de permisos reales y opciones de la sede.
export async function GET(_req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    return NextResponse.json({ ok: true, modules: await getClientModules(context.params.clinicId) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudieron cargar los modulos.", "clinics/[id]/modules GET");
  }
}
