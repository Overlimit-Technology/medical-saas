import { NextResponse } from "next/server";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail, budgetSession, respondSchema } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";

/** GC08 · La recepción registra que el paciente aceptó (todo o por etapas) o rechazó el presupuesto. */
export async function POST(req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("edit");
    const body = respondSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa la respuesta." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await BudgetService.staffRespond(session, { id: params.budgetId, ...body.data })) });
  } catch (error) {
    return budgetFail(error, "No se pudo registrar la respuesta.");
  }
}
