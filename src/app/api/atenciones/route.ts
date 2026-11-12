import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { hasPermission } from "@/lib/permissions";
import { getAtenciones } from "@/server/atenciones/AtencionesService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/atenciones -> próximo paciente, pacientes de hoy y atenciones sin cerrar del Profesional. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (session.role !== "DOCTOR" || !hasPermission(session.role, session.permissions, "CLINICAL_VISITS", session.isSuperAdmin)) {
      throw new Error("Acceso denegado.");
    }
    const data = await getAtenciones(session);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar tus atenciones.");
  }
}
