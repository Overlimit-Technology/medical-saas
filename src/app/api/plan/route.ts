import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { getEntitlements, planUsage } from "@/server/plans/EntitlementsService";

export const dynamic = "force-dynamic";

// GET /api/plan -> PS03: plan, funcionalidades y módulos de IA de la sede (para useFeature). Administración ve
// además el uso frente a los topes.
export async function GET() {
  try {
    const session = await requireClinicSession();
    const entitlements = await getEntitlements(session.clinicId);
    const isAdmin = session.role === "ADMIN" || session.isSuperAdmin === true;
    const usage = isAdmin ? await planUsage(session.clinicId) : null;
    return NextResponse.json({ ok: true, item: { ...entitlements, usage } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error, "No se pudo cargar el plan.");
  }
}
