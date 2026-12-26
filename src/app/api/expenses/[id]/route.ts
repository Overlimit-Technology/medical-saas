import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { payExpense, updateExpense, voidExpense } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, expenseSchema, payActionSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GC02 · PATCH: edita un gasto. */
export async function PATCH(req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = expenseSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el gasto.");
    const item = await updateExpense(session, params.id, body.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar el gasto.");
  }
}

/** GC02 · POST { action: "pay", method, date?, fromShift? }: lo marca pagado (desde la caja, queda como egreso del turno). */
export async function POST(req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = payActionSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Indica cómo se pagó.");
    const item = await payExpense(session, params.id, body.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return expenseFail(error, "No se pudo registrar el pago.");
  }
}

/** GC02 · DELETE: anula el gasto (queda en el historial; los pagados desde la caja no se anulan aquí). */
export async function DELETE(_req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await voidExpense(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return expenseFail(error, "No se pudo anular el gasto.");
  }
}
