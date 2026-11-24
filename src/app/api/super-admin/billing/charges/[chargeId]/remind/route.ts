import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { remindCharge } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

// Recordatorio de pago por correo al administrador. Maximo uno cada 24 h por cobro (409 si no).
export async function POST(_req: Request, context: { params: { chargeId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const result = await remindCharge(context.params.chargeId, g.actor);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo enviar el recordatorio.", "billing/charges/[id]/remind POST");
  }
}
