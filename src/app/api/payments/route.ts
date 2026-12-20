import { NextResponse } from "next/server";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { onlinePaymentsOverview } from "@/server/payments/RefundService";

export const dynamic = "force-dynamic";

/** 3.3 · Caja › Pagos en línea: pagos de los últimos 60 días y alertas. Ver es de caja; devolver es solo de ADMIN. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (!canUseCaja(session)) return NextResponse.json({ ok: false, error: "Acceso denegado." }, { status: 403 });
    const data = await onlinePaymentsOverview(session.clinicId);
    return NextResponse.json({ ok: true, ...data, canRefund: session.role === "ADMIN" || Boolean(session.isSuperAdmin) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los pagos en línea.");
  }
}
