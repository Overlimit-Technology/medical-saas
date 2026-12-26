import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { PaymentError } from "@/server/payments/PaymentService";
import { PaymentProviderError } from "@/server/payments/types";
import { refundOnlinePayment } from "@/server/payments/RefundService";

export const dynamic = "force-dynamic";

const schema = z.object({ amount: z.number().int().positive().nullable().optional(), reason: z.string().trim().min(3).max(300) });

/** 3.3 · «Devolver» (total o parcial) un pago en línea. Solo ADMIN. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe el motivo y un monto válido." }, { status: 400 });
    const { refund } = await refundOnlinePayment({ clinicId: session.clinicId, actorId: session.userId, paymentId: params.id, amount: parsed.data.amount ?? null, reason: parsed.data.reason, req });
    return NextResponse.json({ ok: true, refund: { amount: refund.amount, status: refund.status } });
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PaymentProviderError) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
    return apiError(error, "No se pudo hacer la devolución.");
  }
}
