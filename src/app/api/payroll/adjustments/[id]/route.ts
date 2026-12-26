import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { voidAdjustment } from "@/server/professional-payouts/PayrollService";
import { payrollFail } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

/** GC03 · DELETE: anula un ajuste (no se borra; queda en el historial). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await voidAdjustment(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return payrollFail(error, "No se pudo anular el ajuste.");
  }
}
