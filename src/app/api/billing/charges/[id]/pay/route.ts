import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { payNow } from "@/server/billing/SubscriptionBillingService";

export const dynamic = "force-dynamic";

/** 3.5 · Pagar ahora un cobro con la tarjeta registrada. Solo ADMIN. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const r = await payNow(session.clinicId, params.id);
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "subscription_pay", summary: r.message, entityType: "subscription_charge", entityId: params.id }, req);
    return NextResponse.json({ ok: true, message: r.message });
  } catch (error) {
    return apiError(error, "No se pudo pagar.");
  }
}
