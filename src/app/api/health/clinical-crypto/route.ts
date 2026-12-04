import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireAuthSession, requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { clinicalCryptoHealth } from "@/server/security/clinicalCanary";

export const dynamic = "force-dynamic";

/**
 * GET /api/health/clinical-crypto (PS09) · solo super-admin y Administración.
 * Descifra el registro de control con la clave configurada y responde el estado («ok», «rotating», «mismatch»,
 * «missing» o «invalid») con un mensaje para el equipo. Nunca devuelve nada de la clave. 503 si no se puede guardar.
 */
export async function GET() {
  try {
    const session = await requireAuthSession();
    if (!session.isSuperAdmin) {
      const clinic = await requireClinicSession();
      requireRole(clinic.role, ["ADMIN"]);
    }
    const health = await clinicalCryptoHealth();
    return NextResponse.json(health, { status: health.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "No se pudo revisar el cifrado de la ficha.");
  }
}
