import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { deleteCommissionRule, saveCommissionRule } from "@/server/professional-payouts/PayrollService";
import { badRequest, payrollFail, ruleSchema } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = ruleSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa la regla.");
    const item = await saveCommissionRule(session, body.data, params.id);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return payrollFail(error, "No se pudo guardar la regla.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await deleteCommissionRule(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return payrollFail(error, "No se pudo quitar la regla.");
  }
}
