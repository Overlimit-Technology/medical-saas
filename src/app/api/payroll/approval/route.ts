import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { approve, reopen } from "@/server/professional-payouts/PayrollService";
import { approvalSchema, badRequest, payrollFail } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

/** GC03 · POST {month, doctorId, action}: aprueba (congela montos en la boleta) o reabre una liquidación. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = approvalSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Datos inválidos.");
    if (body.data.action === "reopen") {
      await reopen(session, body.data.month, body.data.doctorId);
      return NextResponse.json({ ok: true });
    }
    const item = await approve(session, body.data.month, body.data.doctorId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return payrollFail(error, "No se pudo actualizar la liquidación.");
  }
}
