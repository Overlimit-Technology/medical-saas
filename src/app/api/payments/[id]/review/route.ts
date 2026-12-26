import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { PaymentError } from "@/server/payments/PaymentService";
import { markPaymentReviewed } from "@/server/payments/RefundService";

export const dynamic = "force-dynamic";

/** 3.3 · Marcar como revisada una alerta de pago (duplicado, abono de cita cancelada o pago sin aplicar). Solo ADMIN. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await markPaymentReviewed({ clinicId: session.clinicId, actorId: session.userId, paymentId: params.id, req });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo marcar.");
  }
}
