import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { appointmentDeposit } from "@/server/payments/RefundService";

export const dynamic = "force-dynamic";

/** 3.3 · ¿La cita tiene un abono pagado en línea? (para preguntar «¿Devolver el abono?» al cancelar). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const deposit = await appointmentDeposit(session.clinicId, params.id);
    return NextResponse.json({ ok: true, deposit, canRefund: session.role === "ADMIN" || Boolean(session.isSuperAdmin) });
  } catch (error) {
    return apiError(error, "No se pudo revisar el abono.");
  }
}
