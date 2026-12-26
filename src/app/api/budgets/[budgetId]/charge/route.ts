import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { CashError, myOpenShift } from "@/server/cash/CashService";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ itemIds: z.array(z.string().max(60)).max(60).nullish() });

/** GC08 · Caja: crea el cobro de lo pendiente de un presupuesto aceptado (después se paga o se abona). */
export async function POST(req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    const body = schema.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa las etapas." }, { status: 400 });
    if (!(await myOpenShift(session))) throw new CashError("No hay una caja abierta. Abre la caja para cobrar.", "NO_SHIFT");
    return NextResponse.json({ ok: true, data: await BudgetService.charge(session, { id: params.budgetId, itemIds: body.data.itemIds }) });
  } catch (error) {
    return budgetFail(error, "No se pudo crear el cobro.");
  }
}
