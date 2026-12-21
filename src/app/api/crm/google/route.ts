import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { hasPermission } from "@/lib/permissions";
import { GoogleApiError } from "@/server/crm/google/googleApi";
import { GoogleReputationService, ReputationError } from "@/server/crm/google/GoogleReputationService";

export const dynamic = "force-dynamic";

const fail = (error: unknown, fallback: string) =>
  error instanceof ReputationError || error instanceof GoogleApiError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status >= 400 ? error.status : 400 }) : apiError(error, fallback);


/** XC07 · Estado de la conexión y última lectura (nota, total, nuevas del mes y últimas reseñas). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) requireRole(session, ["ADMIN"]);
    return NextResponse.json({ ok: true, ...(await GoogleReputationService.overview(session.clinicId)) });
  } catch (error) {
    return fail(error, "No se pudo leer la reputación.");
  }
}
