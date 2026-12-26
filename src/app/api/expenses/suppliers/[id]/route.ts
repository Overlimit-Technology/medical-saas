import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { saveSupplier } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, supplierSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · PATCH: edita, desactiva o reactiva un proveedor. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = supplierSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el proveedor.");
    const item = await saveSupplier(session, body.data, params.id);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar el proveedor.");
  }
}
