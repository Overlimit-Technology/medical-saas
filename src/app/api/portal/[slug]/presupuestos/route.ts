import { NextResponse } from "next/server";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { BudgetService } from "@/server/budgets/BudgetService";

export const dynamic = "force-dynamic";

/** GC08 · Presupuestos que la clínica publicó en el portal del paciente (solo los suyos). */
export async function GET(_req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    return NextResponse.json({ ok: true, items: await BudgetService.portalList(ctx.clinic.clinicId, ctx.patient.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return portalErrorResponse(error, "No se pudieron cargar los presupuestos.");
  }
}
