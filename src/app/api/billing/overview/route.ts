import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { clinicBillingOverview } from "@/server/billing/SubscriptionBillingService";
import { flowConfig } from "@/server/billing/flow";

export const dynamic = "force-dynamic";

/** 3.5 · Plan, próxima cuota desglosada, tarjeta e historial de cobros de la sede. Solo ADMIN. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const overview = await clinicBillingOverview(session.clinicId);
    return NextResponse.json({ ok: true, ...overview, cardMode: flowConfig().simulated ? "simulado" : "real" });
  } catch (error) {
    return apiError(error, "No se pudo cargar la facturación.");
  }
}
