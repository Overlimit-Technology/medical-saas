import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { addAdjustment } from "@/server/professional-payouts/PayrollService";
import { adjustmentSchema, badRequest, payrollFail } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

/** GC03 · POST: bono, descuento o anticipo del mes de un profesional. Queda en el historial. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = adjustmentSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el ajuste.");
    const item = await addAdjustment(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return payrollFail(error, "No se pudo guardar el ajuste.");
  }
}
