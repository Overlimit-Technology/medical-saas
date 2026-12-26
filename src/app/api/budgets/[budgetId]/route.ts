import { NextResponse } from "next/server";
import { z } from "zod";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail, budgetInputSchema, budgetSession } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("view");
    return NextResponse.json({ ok: true, budget: await BudgetService.get(session.clinicId, params.budgetId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return budgetFail(error, "No se pudo cargar el presupuesto.");
  }
}

/** GC08 · Edita un borrador (lo enviado ya no cambia). */
export async function PATCH(req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("edit");
    const body = budgetInputSchema.extend({ patientId: z.string().min(1).max(60) }).safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Revisa los datos del presupuesto." }, { status: 400 });
    const budget = await BudgetService.save(session, { ...body.data, id: params.budgetId });
    return NextResponse.json({ ok: true, budget });
  } catch (error) {
    return budgetFail(error, "No se pudo guardar el presupuesto.");
  }
}

/** GC08 · Borra un borrador. */
export async function DELETE(_req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("edit");
    await BudgetService.discard(session, params.budgetId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return budgetFail(error, "No se pudo borrar el presupuesto.");
  }
}
