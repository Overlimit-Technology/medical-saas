import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { billingBanner } from "@/server/billing/SubscriptionBillingService";

export const dynamic = "force-dynamic";

/** 3.5 · Aviso de pago atrasado o solo lectura para la barra superior (todas las personas de la sede). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const banner = session.isSuperAdmin ? null : await billingBanner(session.clinicId);
    return NextResponse.json({ ok: true, banner, isAdmin: session.role === "ADMIN" });
  } catch (error) {
    return apiError(error, "No se pudo revisar el estado del pago.");
  }
}
