import { NextResponse } from "next/server";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";
import { respondSchema } from "@/server/budgets/budgetsHttp";
import { clientIp } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";

/** GC08 · El paciente acepta (todo o por etapas) o rechaza un presupuesto desde su portal. */
export async function POST(req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const body = respondSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa tu respuesta." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await BudgetService.portalRespond(ctx.clinic.clinicId, ctx.patient.id, params.id, { ...body.data, ip: clientIp(req) })) });
  } catch (error) {
    if (error instanceof BudgetError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return portalErrorResponse(error, "No se pudo guardar tu respuesta.");
  }
}
