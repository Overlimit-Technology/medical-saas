import { NextResponse } from "next/server";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail, budgetInputSchema, budgetSession } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";

/** GC08 · GET: presupuestos del paciente (con ?setup=1, además el catálogo, sus planes y el tope de descuento). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("view");
    const items = await BudgetService.list(session.clinicId, params.id);
    const setup = new URL(req.url).searchParams.get("setup") ? await BudgetService.setup(session, params.id) : null;
    return NextResponse.json({ ok: true, items, setup }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return budgetFail(error, "No se pudieron cargar los presupuestos.");
  }
}

/** GC08 · POST: crea un borrador. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("edit");
    const body = budgetInputSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Revisa los datos del presupuesto." }, { status: 400 });
    const budget = await BudgetService.save(session, { ...body.data, patientId: params.id });
    return NextResponse.json({ ok: true, budget }, { status: 201 });
  } catch (error) {
    return budgetFail(error, "No se pudo guardar el presupuesto.");
  }
}
