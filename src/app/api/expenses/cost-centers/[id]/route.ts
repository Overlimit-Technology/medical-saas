import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { saveCostCenter } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, nameSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · PATCH: renombra, desactiva o reactiva un centro de costo. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = nameSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el nombre.");
    const item = await saveCostCenter(session, body.data, params.id);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar el centro de costo.");
  }
}
